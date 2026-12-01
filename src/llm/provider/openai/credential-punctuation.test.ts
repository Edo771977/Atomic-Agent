import { inspect } from "node:util";
import { performance } from "node:perf_hooks";
import { describe, expect, it, vi } from "vitest";
import { OpenAiHttpError } from "./openai-http.js";
import { OpenAiProvider } from "./openai-provider.js";
import { parseProviderErrorBody } from "./parse-provider-error-body.js";
import { createProviderRedactor, redactProviderDetail, redactProviderError } from "../verify/redact-provider-detail.js";

const keys = ["k", "1", "ab", "abc", "Zx9q", "abc123x", "none", "abcdefgh"];

const fallbackCostForms = ["bs16", "u-chain", "brace"] as const;
const fallbackCostCases = fallbackCostForms.flatMap(form => [8_000, 30_000, 45_000].flatMap(head =>
  ["k", "abc", "long-fixture-key-123"].map(key => ({ form, head, key }))));
function fallbackCostBody(form: typeof fallbackCostForms[number], head: number): string {
  // Exact cost-fb units: the first JSON decode yields 16 backslashes,
  // double-escaped Unicode backslashes, or escaped object-key quotes.
  const unit = form === "bs16" ? '"{' + "\\".repeat(32) + 'x}",'
    : form === "u-chain" ? '"{' + ("\\".repeat(4) + "u005c").repeat(8) + '}",'
      : '"{' + "\\".repeat(3) + '"a' + "\\".repeat(3) + '":1}",';
  let inner = JSON.stringify({ m: "p".repeat(head) });
  for (let depth = 0; depth < 4; depth++) inner = JSON.stringify({ raw: inner });
  let text = "[" + JSON.stringify(inner) + ",";
  while (text.length < 65_400) text += unit;
  text += '\"\"]';
  expect(text.length).toBeLessThanOrEqual(65_536);
  return text;
}

it.each(fallbackCostCases)("bounds residual offset work for a 64 KiB fallback body (%j)", ({ form, head, key }) => {
  const text = fallbackCostBody(form, head);
  const nativeMap = Array.prototype.map;
  let mapped = 0;
  const spy = vi.spyOn(Array.prototype, "map").mockImplementation(function (this: number[], callback, thisArg) {
    if (this.length >= 32_000 && typeof this[0] === "number") mapped += this.length;
    return nativeMap.call(this, callback, thisArg);
  });
  try {
    const safe = createProviderRedactor(key).json(text, 2_000);
    expect(safe.text).toBe(text);
    expect(safe.preview).toBe(text.slice(0, 2_000));
    expect(mapped).toBeLessThanOrEqual(3 * text.length);
  } finally { spy.mockRestore(); }
});

it.each(["k", "abc", "long-fixture-key"])("masks credential contexts created by joining a source preview and tail for %j", key => {
  for (const escaped of [false, true]) {
    const prefix = escaped ? String.raw`api_key:\u0020` : "api_key: ";
    const tail = escaped ? Array.from(key, char => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`).join("") : key;
    const safe = createProviderRedactor(key).json(prefix + key + "board", prefix.length, tail);
    expect(safe.preview).toBe(prefix + "***");
  }
});

it.each(["k", "abc", "long-fixture-key"])("bounds regex compilations for a 64 KiB JSON body with %j", key => {
  const raw = `[${'"",'.repeat(21_800)}"Bearer ${key.length >= 8 ? key : key.toUpperCase()}"]`;
  const body = JSON.parse(raw);
  const NativeRegExp = RegExp;
  let compilations = 0;
  vi.stubGlobal("RegExp", new Proxy(NativeRegExp, {
    construct(target, args) { compilations++; return Reflect.construct(target, args); },
  }));
  try {
    const safe = redactProviderError(body, key) as string[];
    const preview = createProviderRedactor(key).json(raw).text;
    expect(compilations).toBeLessThan(10);
    expect(preview).toBe(`[${'"",'.repeat(21_800)}"Bearer ***"]`);
    expect(safe.filter(value => value !== undefined).length).toBeLessThanOrEqual(1_024);
    // A bounded preview must drop unvisited nodes, never copy their secrets.
    expect(inspect(safe, { maxArrayLength: Infinity })).not.toContain(`Bearer ${key.toUpperCase()}`);
  } finally { vi.unstubAllGlobals(); }
});

it("bounds visits through wide nested provider errors", () => {
  const body = Array.from({ length: 10_000 }, () => ({ message: "Bearer k" }));
  const descriptors = vi.spyOn(Object, "getOwnPropertyDescriptors");
  try {
    const safe = redactProviderError(body, "k");
    expect(descriptors.mock.calls.length).toBeLessThanOrEqual(1_024);
    expect(inspect(safe, { depth: null, maxArrayLength: Infinity })).not.toContain("Bearer k");
  } finally { descriptors.mockRestore(); }
});

it("caps standalone JSON source scanning before unvisited credential text", () => {
  const text = " ".repeat(1_000_000) + "Bearer k";
  expect(createProviderRedactor("k").json(text).text.length).toBeLessThanOrEqual(65_536);
});

it("bounds repeated content matching within one JSON scan", () => {
  const nativeMatchAll = String.prototype.matchAll;
  let evaluations = 0;
  const spy = vi.spyOn(String.prototype, "matchAll").mockImplementation(function (this: string, pattern: RegExp) {
    if (String(this) === "k") evaluations++;
    return nativeMatchAll.call(this, pattern);
  });
  try {
    const text = "[" + '"k",'.repeat(16_383) + '""]';
    expect(createProviderRedactor("k").json(text).text).toBe(text);
    expect(evaluations).toBeLessThan(20);
  } finally { spy.mockRestore(); }
});

it("keeps repeated JSON content isolated by credential context and invocation", () => {
  const redact = createProviderRedactor("k");
  const text = String.raw`["k","k",{"api_key":"\u006b"},"k",{"token":"\u006b"}]`;
  const safe = String.raw`["k","k",{"api_key":"***"},"k",{"token":"***"}]`;
  expect(redact.json(text).text).toBe(safe);
  expect(redact.json('["k","k"]').text).toBe('["k","k"]');
});

it.each(["Zx9q", "sk-fixture-12345"])("keeps the scan-budget fallback for credential-bearing text %j", key => {
  const value = key === "Zx9q" ? key.toUpperCase() : key;
  let data = value + ". details " + "v".repeat(59_000);
  for (let depth = 0; depth < 4; depth++) data = JSON.stringify({ data });
  const safe = createProviderRedactor(key === "Zx9q" ? key : "absent-credential").json(JSON.stringify({ data }));
  expect(safe.text).not.toContain(value);
  expect(safe.text).toContain("***");
  expect(safe.text).not.toContain("v".repeat(128));
  expect(safe.text.length).toBeLessThan(1_000);
});

it("preserves transport cause chains before spending the node budget on extra properties", () => {
  const make = (cause?: Error) => {
    const error = Object.assign(new Error("Bearer k"), { payload: Array.from({ length: 2_000 }, () => "Bearer k") });
    Object.defineProperty(error, "stack", { value: "Error: Bearer k", configurable: true });
    return Object.assign(error, { code: "ECONNRESET", status: 502, cause });
  };
  const error = make(make(make()));
  let safe = redactProviderError(error, "k") as typeof error;
  for (let depth = 0; depth < 3; depth++) {
    expect(safe, `cause depth ${depth}`).toBeInstanceOf(Error);
    expect(safe.message).toBe("Bearer ***");
    expect(safe.stack).toBe("Error: Bearer ***");
    expect(safe.code).toBe("ECONNRESET");
    expect(safe.status).toBe(502);
    safe = safe.cause as typeof error;
  }
  expect(inspect(redactProviderError(error, "k"), { depth: null, maxArrayLength: Infinity })).not.toContain("Bearer k");
});

it.each([false, true])("preserves cause before wide properties on plain transport objects (Error cause: %j)", asError => {
  const leaf = asError ? Object.assign(new Error("Bearer k"), { code: "ECONNRESET", status: 502 })
    : { message: "Bearer k", code: "ECONNRESET", status: 502 };
  const inner = { details: Array.from({ length: 5_000 }, () => "Bearer k"), cause: leaf };
  const outer = { details: Array.from({ length: 5_000 }, () => "Bearer k"), cause: inner };
  const safe = redactProviderError(outer, "k") as typeof outer;
  expect(safe.cause).toBeDefined();
  expect(safe.cause.cause).toBeDefined();
  expect(safe.cause.cause.message).toBe("Bearer ***");
  expect(safe.cause.cause.code).toBe("ECONNRESET");
  expect(safe.cause.cause.status).toBe(502);
  expect(inspect(safe, { depth: null, maxArrayLength: Infinity })).not.toContain("Bearer k");
});
const forms = [
  "Incorrect API key provided: K. You can find your API key at …",
  "Invalid token: Bearer K.", "api_key: K.", "key K-revoked",
  "Unknown credential K_ …", "The key 'K' is invalid", '"access_token":"K"',
  "provided: K", "credential K", "token: K",
  ...[".", ",", ";", "-", ")", "'", '"'].flatMap(mark =>
    [" ", "", '"', "'"].map(after => `api_key: K${mark}${after}`)),
];

it.each(keys)("masks credential %j in every public HTTP error surface", async key => {
  for (const form of forms) {
    const message = form.replace("K", key);
    const safe = form.replace("K", "***");
    expect(redactProviderDetail(message, key), form).toBe(safe);
    const provider = new OpenAiProvider({ id: "fixture", baseUrl: "https://fixture.example", apiKey: key,
      defaultChatModel: "alias", fetchImpl: async () => new Response(JSON.stringify({ error: { message } }), { status: 401 }) });
    let caught: unknown;
    try { await provider.complete({ prompt: "hello" }); } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(OpenAiHttpError);
    const error = caught as OpenAiHttpError;
    expect(error.body?.message, form).toBe(safe);
    expect(error.message, form).toContain(JSON.stringify(safe));
    expect(error.stack, form).toContain(JSON.stringify(safe));
    expect(inspect(error), form).not.toContain(message);
    expect(inspect(error), form).toContain("***");
  }
});

it.each(keys)("preserves ordinary text with credential %j", key => {
  for (const text of ["(1)", "must be 1", "a valid number", "only 1 is allowed", "Bearer authentication is required", "keyboard", "monkey"]) {
    expect(redactProviderDetail(text, key)).toBe(text);
  }
  expect(redactProviderDetail(`prefix${key}suffix`, key)).toBe(key.length >= 8 ? "prefix***suffix" : `prefix${key}suffix`);
});

const contexts = ["Incorrect API key provided: K", "Bearer K", "api_key: K", "key K",
  "authorization=K", '"access_token":"K', "token: K", "credential K", "provided: K"];
const repeatedPunctuation = contexts.flatMap(context =>
  ["..", "...", ".)", ".]", ".”"].flatMap(marks =>
    [" tail", "", '"', "'", ")", "]"].map(after => `${context}${marks}${after}`)));

async function complete(provider: OpenAiProvider, mode: "complete" | "completeStream"): Promise<void> {
  if (mode === "complete") await provider.complete({ prompt: "hello" });
  else for await (const _chunk of provider.completeStream({ prompt: "hello" })) { /* drain */ }
}

function transportError(message: string): Error {
  const cause = new Error(message);
  const error = new Error(message, { cause });
  // Model a transport's serialized stack; V8 also supports lazy accessors.
  for (const item of [error, cause]) Object.defineProperty(item, "stack", { value: `Error: ${message}`, configurable: true });
  return error;
}

async function checkPublicSurfaces(key: string, mode: "complete" | "completeStream", corpus: string[]): Promise<void> {
  for (const form of corpus) {
    const message = form.replace(/K(?=[^K]*$)/, () => key);
    const safe = form.replace(/K(?=[^K]*$)/, "***");
    expect(redactProviderDetail(message, key), form).toBe(safe);
    const provider = new OpenAiProvider({ id: "fixture", baseUrl: "https://fixture.example", apiKey: key,
      defaultChatModel: "alias", fetchImpl: async () => new Response(JSON.stringify({ error: { message } }), { status: 401 }) });
    let caught: unknown;
    try { await complete(provider, mode); } catch (error) { caught = error; }
    expect(caught, form).toBeInstanceOf(OpenAiHttpError);
    const error = caught as OpenAiHttpError;
    expect(error.body?.message, form).toBe(safe);
    expect(error.body?.text, form).toContain(JSON.stringify(safe));
    expect(error.message, form).toContain(JSON.stringify(safe));
    expect(error.stack, form).toContain(JSON.stringify(safe));
    expect(inspect(error), form).not.toContain(message);
    expect(inspect(error), form).toContain("***");

    const nested = redactProviderError(transportError(message), key) as Error;
    expect(nested.message, form).toBe(safe);
    expect(nested.stack, form).toContain(safe);
    expect((nested.cause as Error).message, form).toBe(safe);
    expect((nested.cause as Error).stack, form).toContain(safe);
    expect(inspect(nested), form).not.toContain(message);
  }
  // Also exercise the real transport cause chain through both provider APIs.
  const message = corpus[0]!.replace("K", key);
  const safe = corpus[0]!.replace("K", "***");
  const provider = new OpenAiProvider({ id: "fixture", baseUrl: "https://fixture.example", apiKey: key,
    defaultChatModel: "alias", fetchImpl: async () => { throw transportError(message); } });
  let caught: unknown;
  try { await complete(provider, mode); } catch (error) { caught = error; }
  expect(caught).toBeInstanceOf(OpenAiHttpError);
  const error = caught as OpenAiHttpError;
  expect(error.message).toContain(safe);
  expect(error.stack).toContain(safe);
  expect((error.cause as Error).message).toBe(safe);
  expect((error.cause as Error).stack).toContain(safe);
  expect(((error.cause as Error).cause as Error).message).toBe(safe);
  expect(((error.cause as Error).cause as Error).stack).toContain(safe);
  expect(inspect(error)).not.toContain(message);
}

describe.each(["complete", "completeStream"] as const)("short credentials in %s", mode => {
  it.each([String.raw`api\u005fkey`, String.raw`to\u006ben`, String.raw`author\u0069zation`])("preserves residual credential-field contexts for %s", async field => {
    const text = JSON.stringify({ error: { [field]: "k" } });
    const safe = JSON.stringify({ error: { [field]: "***" } });
    expect(createProviderRedactor("k").json(text).text).toBe(safe);
    const provider = new OpenAiProvider({ id: "fixture", baseUrl: "https://fixture.example", apiKey: "k",
      defaultChatModel: "alias", fetchImpl: async () => new Response(text, { status: 401 }) });
    let caught: unknown;
    try { await complete(provider, mode); } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(OpenAiHttpError);
    expect((caught as OpenAiHttpError).body?.text).toBe(safe);
  });
  it.each(["plain", "brace", "json"] as const)("keeps residual credentials masked in a decoded upstream tail (%s)", async form => {
    const key = "abcd/efgh1234";
    const message = String.raw`invalid api_key: abcd\/efgh1234. upstream`;
    const raw = form === "plain" ? message : form === "brace" ? "{ " + message : JSON.stringify({ error: { message } });
    const text = JSON.stringify({ error: { message: "wrapped", metadata: { raw } } });
    const provider = new OpenAiProvider({ id: "fixture", baseUrl: "https://fixture.example", apiKey: key,
      defaultChatModel: "alias", fetchImpl: async () => new Response(text, { status: 401 }) });
    let caught: unknown;
    try { await complete(provider, mode); } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(OpenAiHttpError);
    const error = caught as OpenAiHttpError;
    expect(error.body?.text).toContain("***");
    expect(error.body?.text).not.toContain("abcd");
    expect(error.body?.upstreamMessage).not.toContain("abcd");
    expect(inspect(error)).not.toContain("abcd");
  });
  it.each(fallbackCostCases)("bounds 64 KiB fallback diagnostics relative to an unescaped body (%j)", async ({ form, head, key }) => {
    const text = fallbackCostBody(form, head);
    const baseline = '["' + "p".repeat(text.length - 4) + '"]';
    const bodies = [baseline, text];
    const providers = bodies.map(body => new OpenAiProvider({ id: "fixture", baseUrl: "https://fixture.example", apiKey: key,
      defaultChatModel: "alias", fetchImpl: async () => new Response(body, { status: 401 }) }));
    const samples: number[][] = [[], []];
    async function measure(index: number): Promise<void> {
      const started = performance.now();
      let caught: unknown;
      try { await complete(providers[index]!, mode); } catch (error) { caught = error; }
      const elapsed = performance.now() - started;
      expect(caught).toBeInstanceOf(OpenAiHttpError);
      expect((caught as OpenAiHttpError).body?.text).toBe(bodies[index]!.slice(0, 2_000));
      samples[index]!.push(elapsed);
    }
    // Warm both paths, then interleave five samples so suite load affects both.
    await measure(0);
    await measure(1);
    samples.forEach(values => values.length = 0);
    for (let run = 0; run < 5; run++) {
      await measure(run % 2);
      await measure(1 - run % 2);
    }
    const [baselineMedian, fallbackMedian] = samples.map(values => values.sort((a, b) => a - b)[2]!);
    // Loaded Windows runners exceeded 6x with the optimized code. Repeating
    // whole-body decoding still crosses 8x on the same fixtures.
    expect(fallbackMedian! / baselineMedian!, `${mode}: ${JSON.stringify({ form, head, key })}`).toBeLessThan(8);
  });
  it("masks a short key containing a vendor shape at the preview cutoff", async () => {
    const key = "a.sk-ab";
    const message = "api_key: a.sk-abcdefgh";
    const cutoff = "api_key: ".length + key.length;
    expect(createProviderRedactor(key).json(message, cutoff).preview).toBe("api_key: ***");
    const prefix = '{"error":{"message":"';
    const head = prefix + "x".repeat(2_000 - prefix.length - 1 - cutoff) + " ";
    const text = head + message + '"}}';
    const safe = head + "api_key: ***";
    expect(createProviderRedactor(key).json(text, 2_000).preview).toBe(safe);
    const provider = new OpenAiProvider({ id: "fixture", baseUrl: "https://fixture.example", apiKey: key,
      defaultChatModel: "alias", fetchImpl: async () => new Response(text, { status: 401 }) });
    let caught: unknown;
    try { await complete(provider, mode); } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(OpenAiHttpError);
    expect((caught as OpenAiHttpError).body?.text).toBe(safe);
  });
  it.each([false, true])("preserves Bearer at a preview cutoff inside a known key (escaped: %j)", async escaped => {
    const key = "long-fixture-key";
    const prefix = '{"error":{"message":"';
    const label = escaped ? String.raw`Bearer\u0020` : "Bearer ";
    for (const visible of [1, 8, key.length - 1]) {
      const head = prefix + "x".repeat(2_000 - prefix.length - 1 - label.length - visible) + " " + label;
      const text = head + key + '. upstream"}}';
      const safe = head + "***";
      expect(createProviderRedactor(key).json(text, 2_000).preview, `${visible} visible characters`).toBe(safe);
      const provider = new OpenAiProvider({ id: "fixture", baseUrl: "https://fixture.example", apiKey: key,
        defaultChatModel: "alias", fetchImpl: async () => new Response(text, { status: 401 }) });
      let caught: unknown;
      try { await complete(provider, mode); } catch (error) { caught = error; }
      expect(caught).toBeInstanceOf(OpenAiHttpError);
      expect((caught as OpenAiHttpError).body?.text).toBe(safe);
    }
  });
  it.each(["solidus", "unicode", "backslash"] as const)("masks residual JSON credential escapes without exhausting the budget (%s)", async spelling => {
    const key = spelling === "backslash" ? "abcd\\efgh1234" : "abcd/efgh1234";
    let encoded = spelling === "solidus" ? String.raw`abcd\/efgh1234`
      : spelling === "unicode" ? String.raw`abcd\u002fefgh1234` : String.raw`abcd\\efgh1234`;
    for (let passes = 1; passes <= 3; passes++) {
      const message = `invalid api_key: ${encoded}. upstream`;
      const safe = "invalid api_key: ***. upstream";
      const text = JSON.stringify({ error: { message } });
      const safeJson = JSON.stringify({ error: { message: safe } });
      expect(text.length).toBeLessThan(2_000);
      expect(createProviderRedactor(key).json(text).text, `${passes} passes`).toBe(safeJson);
      const provider = new OpenAiProvider({ id: "fixture", baseUrl: "https://fixture.example", apiKey: key,
        defaultChatModel: "alias", fetchImpl: async () => new Response(text, { status: 401 }) });
      let caught: unknown;
      try { await complete(provider, mode); } catch (error) { caught = error; }
      expect(caught).toBeInstanceOf(OpenAiHttpError);
      const error = caught as OpenAiHttpError;
      expect(error.body?.message, `${passes} passes`).toBe(safe);
      expect(error.body?.text).toBe(safeJson);
      expect(error.message).toBe(`openai provider 401: ${safeJson}`);
      expect(error.stack).toContain(error.message);
      expect(inspect(error)).not.toContain(encoded);
      encoded = encoded.replaceAll("\\", "\\\\");
    }
  });
  it.each(["task-runner", "disk-usage", "ask-me"])("preserves key-free path %s when the JSON scan budget expires", async name => {
    for (const levels of [4, 5]) {
      let text = JSON.stringify({ error: { message: `file C:\\Users\\dev\\${name}\\log.txt not found`, pad: "p".repeat(58_000) } });
      for (let depth = 0; depth < levels; depth++) text = JSON.stringify({ error: { message: "wrapped", metadata: { raw: text } } });
      const safe = createProviderRedactor("absent-credential").json(text, 2_000);
      expect(safe.text, `${levels} levels`).toBe(text);
      expect(safe.preview, `${levels} levels`).toBe(text.slice(0, 2_000));
      const provider = new OpenAiProvider({ id: "fixture", baseUrl: "https://fixture.example", apiKey: "absent-credential",
        defaultChatModel: "alias", fetchImpl: async () => new Response(text, { status: 401 }) });
      let caught: unknown;
      try { await complete(provider, mode); } catch (error) { caught = error; }
      expect(caught).toBeInstanceOf(OpenAiHttpError);
      expect((caught as OpenAiHttpError).body?.text).toBe(text.slice(0, 2_000));
    }
  });
  it.each(["sk-fixture-123456", "AIzaFixtureKey123456", "Bearer fixture-token123456"])("keeps vendor-key fallback for %s including escapes", value => {
    for (const escaped of [false, true]) {
      for (const levels of [4, 5]) {
        let text = JSON.stringify({ error: { message: value, pad: "p".repeat(58_000) } });
        if (escaped) text = text.replaceAll(value, Array.from(value, char => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`).join(""));
        for (let depth = 0; depth < levels; depth++) text = JSON.stringify({ error: { message: "wrapped", metadata: { raw: text } } });
        const safe = createProviderRedactor("absent-credential").json(text, 2_000);
        expect(safe.text).toContain("***");
        expect(safe.preview).toContain("***");
        expect(safe.text).not.toContain("p".repeat(128));
        expect(safe.text.length).toBeLessThan(1_000);
        if (!escaped) expect(safe.text).not.toContain(value);
        if (escaped && value === "AIzaFixtureKey123456") expect(safe.text).not.toContain("u0046");
      }
    }
  });
  it.each(["k", "1", "ab", "abc"])("redacts escaped credential contexts at the body cutoff for %j", async key => {
    const prefix = '{"error":{"message":"';
    for (const form of [String.raw`api_key:\tKboard`, String.raw`Bearer\nKboard`, String.raw`api_key:\u0020\u0020Kboard`, "api_key:  Kboard"]) {
      const value = form.replace("K", key);
      const text = prefix + "x".repeat(2_000 - prefix.length - 1 - form.indexOf("K") - key.length) + " " + value + '"}}';
      const provider = new OpenAiProvider({ id: "fixture", baseUrl: "https://fixture.example", apiKey: key,
        defaultChatModel: "alias", fetchImpl: async () => new Response(text, { status: 401 }) });
      let caught: unknown;
      try { await complete(provider, mode); } catch (error) { caught = error; }
      expect(caught).toBeInstanceOf(OpenAiHttpError);
      const error = caught as OpenAiHttpError;
      expect(error.body?.text, form).toMatch(/\*{1,3}$/);
      expect(createProviderRedactor(key).json(text, 2_000).preview, form).toBe(error.body?.text);
    }
  });
  it.each(["literal", "solidus", "unicode", "backslash", "vendor-unicode"] as const)("masks encoded credentials when the JSON scan budget expires (%s)", async spelling => {
    const key = spelling === "vendor-unicode" ? "absent-credential" : spelling === "backslash" ? "abcd\\efgh1234" : "abcd/efgh1234";
    const echoed = spelling === "vendor-unicode" ? "sk-fixture-123456" : key;
    const unescape = (value: string) => {
      for (let depth = 0; depth < 16; depth++) {
        const next = value.replace(/\\u([0-9a-f]{4})/gi, (_match, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
          .replace(/\\([\\/])/g, "$1");
        if (next === value) break;
        value = next;
      }
      return value;
    };
    for (const padding of [58_000, 40_000]) {
      for (const levels of [3, 4, 5, 6]) {
        let text = JSON.stringify({ error: { message: `invalid api_key: ${echoed}. upstream`, pad: "p".repeat(padding) } });
        if (spelling === "solidus") text = text.replaceAll("/", String.raw`\/`);
        if (spelling === "unicode" || spelling === "vendor-unicode") text = text.replaceAll(echoed, Array.from(echoed, char => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`).join(""));
        for (let depth = 0; depth < levels; depth++) text = JSON.stringify({ error: { message: "wrapped", metadata: { raw: text } } });
        const provider = new OpenAiProvider({ id: "fixture", baseUrl: "https://fixture.example", apiKey: key,
          defaultChatModel: "alias", fetchImpl: async () => new Response(text, { status: 401 }) });
        let caught: unknown;
        try { await complete(provider, mode); } catch (error) { caught = error; }
        expect(caught).toBeInstanceOf(OpenAiHttpError);
        const preview = (caught as OpenAiHttpError).body!.text;
        expect(unescape(preview), `${spelling}, ${levels} levels, ${padding} pad`).not.toContain(echoed);
        expect(preview).toContain("***");
      }
    }
  });
  it.each(["k", "1", "ab", "abc"])("redacts escaped credential contexts at the message cutoff for %j", async key => {
    const prefix = '{"error":{"message":"';
    for (const form of [String.raw`api_key:\tKboard`, String.raw`Bearer\nKboard`, String.raw`api_key:\u0020\u0020Kboard`, "api_key:  Kboard"]) {
      const value = form.replace("K", key);
      const labelLength = form.indexOf("K");
      const text = prefix + "x".repeat(300 - prefix.length - 1 - labelLength - key.length) + " " + value + '"}}';
      const provider = new OpenAiProvider({ id: "fixture", baseUrl: "https://fixture.example", apiKey: key,
        defaultChatModel: "alias", fetchImpl: async () => new Response(text, { status: 401 }) });
      let caught: unknown;
      try { await complete(provider, mode); } catch (error) { caught = error; }
      expect(caught).toBeInstanceOf(OpenAiHttpError);
      const error = caught as OpenAiHttpError;
      expect(error.message, form).toMatch(/\*{1,3}$/);
      expect(error.message.length).toBeLessThanOrEqual("openai provider 401: ".length + 300);
      expect(error.stack).toContain(error.message);
      expect(redactProviderDetail(value, key, labelLength + key.length), form).toMatch(/\*{1,3}$/);
    }
  });
  it.each(["k", "never-used-fixture-key"])("preserves key-free multiply encoded JSON at the scan budget for %j", async key => {
    let data = "v".repeat(59_000);
    for (let depth = 0; depth < 4; depth++) data = JSON.stringify({ data });
    const text = JSON.stringify({ error: { message: data } });
    const provider = new OpenAiProvider({ id: "fixture", baseUrl: "https://fixture.example", apiKey: key,
      defaultChatModel: "alias", fetchImpl: async () => new Response(text, { status: 401 }) });
    let caught: unknown;
    try { await complete(provider, mode); } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(OpenAiHttpError);
    expect((caught as OpenAiHttpError).body?.text).toBe(text.slice(0, 2_000));
    expect((caught as OpenAiHttpError).body?.text).toHaveLength(2_000);
  });
  it.each(["k", "abc", "long-fixture-key"])("bounds invalid JSON escape decoding to 50 ms for %j", async key => {
    const array = (item: string) => "[" + (item + ",").repeat(Math.floor(65_532 / (item.length + 1))) + '""]';
    for (const text of [String.raw`"\x"`.repeat(16_384), array(String.raw`"\x"`), array(String.raw`"\u00"`), array('"\\n\u0001"')]) {
      const provider = new OpenAiProvider({ id: "fixture", baseUrl: "https://fixture.example", apiKey: key,
        defaultChatModel: "alias", fetchImpl: async () => new Response(text, { status: 401 }) });
      const started = performance.now();
      let caught: unknown;
      try { await complete(provider, mode); } catch (error) { caught = error; }
      const elapsed = performance.now() - started;
      expect(caught).toBeInstanceOf(OpenAiHttpError);
      expect(elapsed, `body length ${text.length}`).toBeLessThan(50);
    }
  });
  it.each(["k", "1", "ab", "abc", "Zx9q", "abc123x", "long-fixture-key"])("masks escaped contexts inside invalid JSON strings for %j", async key => {
    for (const invalid of [String.raw`\x`, String.raw`\u12G4`, "\n", "\t", "\0"]) {
      for (const form of [String.raw`api_key:\tK. upstream`, String.raw`api_key:\nK. upstream`, "api_key:  K. upstream",
        String.raw`Bearer\nK. upstream`, String.raw`token\tK expired`, String.raw`api\u005fkey:\tK. upstream`,
        String.raw`api_key:\u0009K. upstream`, String.raw`authorization:\tBasic K. upstream`]) {
        const envelope = (value: string) => '{"error":{"message":"' + invalid + " " + value + '"}}';
        const text = envelope(form.replace("K", key));
        const safe = envelope(form.replace("K", "***"));
        const provider = new OpenAiProvider({ id: "fixture", baseUrl: "https://fixture.example", apiKey: key,
          defaultChatModel: "alias", fetchImpl: async () => new Response(text, { status: 401 }) });
        let caught: unknown;
        try { await complete(provider, mode); } catch (error) { caught = error; }
        expect(caught).toBeInstanceOf(OpenAiHttpError);
        const error = caught as OpenAiHttpError;
        expect(error.body?.text, JSON.stringify({ invalid, form })).toBe(safe);
        expect(error.message).toBe(`openai provider 401: ${safe}`);
        expect(error.stack).toContain(error.message);
      }
    }
  });
  it.each(["k", "1", "ab", "abc", "Zx9q", "abc123x", "long-fixture-key"])("isolates decoded upstream JSON from unterminated source strings for %j", async key => {
    for (const whitespace of ["\t", "\n", "  "]) {
      for (const raw of [JSON.stringify({ error: { message: `api_key:${whitespace}${key}. upstream` } }),
        '{"error":{"message":"api_key:' + "\\" + whitespace + key + '. upstream"}}']) {
        const json = JSON.stringify({ error: { message: "Provider returned error", metadata: { raw } } });
        for (const garbage of ['" trailing garbage', '"', String.raw`"\\`, 'x"', String.raw`"a\\"b`,
          String.raw`"a\"b`, String.raw`"a\\\"b`, '["', '{"tail":"', '"\t']) {
          const text = json.padEnd(2_000, " ") + garbage;
          const provider = new OpenAiProvider({ id: "fixture", baseUrl: "https://fixture.example", apiKey: key,
            defaultChatModel: "alias", fetchImpl: async () => new Response(text, { status: 401 }) });
          let caught: unknown;
          try { await complete(provider, mode); } catch (error) { caught = error; }
          expect(caught).toBeInstanceOf(OpenAiHttpError);
          const error = caught as OpenAiHttpError;
          const mask = (value: string) => value.replaceAll(`${key}. upstream`, "***. upstream");
          expect(error.body?.text, JSON.stringify({ whitespace, garbage, raw })).toBe(mask(text.slice(0, 2_000)) + "\n" + mask(raw));
          expect(error.body?.text).not.toContain(`${key}. upstream`);
        }
      }
    }
  });
  it.each(["k", "1", "ab"])("masks bare tiny token credentials followed by status for %j", async key => {
    await checkPublicSurfaces(key, mode, [
      ...["expired", "revoked", "invalid", "disabled"].flatMap(status =>
        [`token K ${status}`, `the token K ${status}`, `tokens K ${status}`, `token\tK ${status}`]),
      "Token K expired at 12:00", "access token K expired", "refresh token K revoked",
    ]);
  });
  it.each(["is", "be", "IS", "BE"])("preserves functional tiny token prose for %j", key => {
    for (const label of ["token", "tokens"]) {
      expect(redactProviderDetail(`${label} ${key} expired`, key)).toBe(`${label} ${key} expired`);
    }
  });
  it.each(["a", "an", "to", "no", "in", "on", "by", "of"])("masks nonauxiliary tiny token-status credentials for %j", async key => {
    await checkPublicSurfaces(key, mode, ["token K expired", "refresh token K expired session", "token K revoked", "token K invalid", "token K disabled"]);
  });
  it.each(["k", "1", "ab", "abc"])("redacts credential contexts created by the message cutoff for %j", async key => {
    const prefix = '{"error":{"message":"';
    const text = prefix + "x".repeat(300 - prefix.length - " api_key: ".length - key.length)
      + ` api_key: ${key}board"}}`;
    const provider = new OpenAiProvider({ id: "fixture", baseUrl: "https://fixture.example", apiKey: key,
      defaultChatModel: "alias", fetchImpl: async () => new Response(text, { status: 401 }) });
    let caught: unknown;
    try { await complete(provider, mode); } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(OpenAiHttpError);
    const error = caught as OpenAiHttpError;
    expect(error.message).toMatch(/api_key: \*{1,3}$/);
    expect(error.message.length).toBeLessThanOrEqual("openai provider 401: ".length + 300);
    expect(error.stack).toContain(error.message);
    expect(redactProviderDetail(`api_key: ${key}board`, key, "api_key: ".length + key.length)).toMatch(/api_key: \*{1,3}$/);
  });
  it.each([
    ["k", "a key k-means model"], ["1", "a key 1-means model"], ["ab", "a key ab-means model"],
    ["is", "token is expired"], ["is", "tokens is expired"],
  ] as const)("preserves tiny-key prose for %j in %j", async (key, message) => {
    expect(redactProviderDetail(message, key)).toBe(message);
    const provider = new OpenAiProvider({ id: "fixture", baseUrl: "https://fixture.example", apiKey: key,
      defaultChatModel: "alias", fetchImpl: async () => new Response(JSON.stringify({ error: { message } }), { status: 401 }) });
    let caught: unknown;
    try { await complete(provider, mode); } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(OpenAiHttpError);
    const error = caught as OpenAiHttpError;
    expect(error.body?.message).toBe(message);
    expect(error.body?.text).toBe(JSON.stringify({ error: { message } }));
    expect(error.message).toContain(message);
    expect(error.stack).toContain(message);
    expect(inspect(error)).toContain(message);
    expect((redactProviderError(transportError(message), key) as Error).message).toBe(message);
  });
  it.each(["k", "abc", "long-fixture-key"])("bounds escaped-quote scanning to 50 ms for %j", async key => {
    const prefix = '{"error":{"message":"';
    const repeated = JSON.stringify(key) + ",";
    for (const text of [
      '\\"'.repeat(32_768),
      prefix + '\\"'.repeat(Math.floor((65_536 - prefix.length) / 2)),
      JSON.stringify({ error: { message: '"'.repeat(32_700) } }),
      "[" + repeated.repeat(Math.floor(65_532 / repeated.length)) + '""]',
    ]) {
      const provider = new OpenAiProvider({ id: "fixture", baseUrl: "https://fixture.example", apiKey: key,
        defaultChatModel: "alias", fetchImpl: async () => new Response(text, { status: 401 }) });
      const started = performance.now();
      let caught: unknown;
      try { await complete(provider, mode); } catch (error) { caught = error; }
      const elapsed = performance.now() - started;
      expect(caught).toBeInstanceOf(OpenAiHttpError);
      expect(elapsed, `body length ${text.length}`).toBeLessThan(50);
    }
  });
  it.each(["k", "1", "ab", "long-fixture-key"])("keeps the complete decoded upstream tail after padded JSON for %j", async key => {
    const raw = "x\n" + "a ".repeat(700) + `api_key: ${key}. upstream details`;
    const json = JSON.stringify({ error: { message: "Provider returned error", metadata: { raw } } });
    const at = raw.indexOf(key, raw.indexOf("api_key:") + 8);
    for (const offset of [-1, 0, 1, key.length - 1, key.length, key.length + 1]) {
      const text = json.padEnd(2_001 + at + offset, " ");
      const provider = new OpenAiProvider({ id: "fixture", baseUrl: "https://fixture.example", apiKey: key,
        defaultChatModel: "alias", fetchImpl: async () => new Response(text, { status: 401 }) });
      let caught: unknown;
      try { await complete(provider, mode); } catch (error) { caught = error; }
      expect(caught).toBeInstanceOf(OpenAiHttpError);
      const error = caught as OpenAiHttpError;
      const mask = (value: string) => value.replaceAll(`api_key: ${key}`, "api_key: ***");
      expect(error.body?.text, `offset ${offset}`).toBe(mask(text.slice(0, 2_000)) + "\n" + mask(raw));
      expect(error.body?.text).not.toContain(`api_key: ${key}`);
      expect(error.body?.text).toMatch(/api_key: \*\*\*\. upstream details$/);
    }
  });
  it.each(["k", "1", "ab", "is"])("masks quoted tiny bearer/basic credential %j", async key => {
    await checkPublicSurfaces(key, mode,
      ["Bearer K", "Bearer: K", "authorization: Basic K", "authorization: Bearer K"].flatMap(context =>
        ["'K'", '"K"', "`K`", "«K»", "<K>", "&lt;K&gt;"].map(quoted => context.replace("K", quoted))));
  });
  it.each([
    ["1", ["tokens: 1 used", "max-tokens: 1", "Requested tokens: 1, limit 0", "tokens=1 used", "token: 1 used"]],
    ["is", ["Authorization is required", "password is required", "secret is missing", "api_token is missing"]],
    ["none", ["key none-such", "key none-rotated", "token none-means"]],
    ["abc", ["token abc-means", "key abc-other", "api_key: abc-rotated"]],
    ["Zx9q", ["token Zx9q-means", "credential Zx9q-other"]],
    ["abc123x", ["key abc123x-means"]],
  ] as const)("preserves noncredential labels and hyphens for %j", async (key, messages) => {
    for (const message of messages) {
      expect(redactProviderDetail(message, key)).toBe(message);
      const provider = new OpenAiProvider({ id: "fixture", baseUrl: "https://fixture.example", apiKey: key,
        defaultChatModel: "alias", fetchImpl: async () => new Response(JSON.stringify({ error: { message } }), { status: 401 }) });
      let caught: unknown;
      try { await complete(provider, mode); } catch (error) { caught = error; }
      expect(caught).toBeInstanceOf(OpenAiHttpError);
      const error = caught as OpenAiHttpError;
      expect(error.body?.message).toBe(message);
      expect(error.body?.text).toBe(JSON.stringify({ error: { message } }));
      expect(error.message).toContain(message);
      expect(error.stack).toContain(message);
      expect(inspect(error)).toContain(message);
    }
  });
  it.each([
    '{ "error": {"message":"Provider returned error", "metadata":{"raw":"api_key: k.\\nupstream details"}} }',
    JSON.stringify({ error: { message: "Provider returned error", metadata: {
      raw: JSON.stringify({ error: { message: "api_key: k.\nupstream details" } }),
    } } }),
    '{ "error": {"message":"api_key: k", "id":12345678901234567890} }',
    '{"error":{"message":"api_key: k","detail":' + '{"nested":'.repeat(20) + '"Bearer k"' + '}'.repeat(20) + '}}',
    '{"error":{"message":"api_key: \\u006b.\\ninvalid", "api_key":"\\u006b"}}',
    '{"error":{"message":"api\\u0020key: \\u006b.\\n' + 'x'.repeat(3_000) + '"}}',
    // A valid 64 KiB array exceeds the object-visit budget, but its source
    // text and the credential at the end must still be preserved/masked.
    `[${'"",'.repeat(21_800)}"Bearer k"]`,
  ])("preserves original JSON diagnostics and decoded upstream text: %s", async raw => {
    const provider = new OpenAiProvider({ id: "fixture", baseUrl: "https://fixture.example", apiKey: "k",
      defaultChatModel: "alias", fetchImpl: async () => new Response(raw, { status: 401 }) });
    let caught: unknown;
    try { await complete(provider, mode); } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(OpenAiHttpError);
    const error = caught as OpenAiHttpError;
    const mask = (text: string) => text.replaceAll("\\u006b", "***").replaceAll("api_key: k", "api_key: ***").replaceAll("Bearer k", "Bearer ***");
    expect(error.body?.text).toBe(mask(parseProviderErrorBody(raw).text));
    expect(error.message).toBe(`openai provider 401: ${mask(raw).slice(0, 300)}`);
    expect(error.stack).toContain(error.message);
    if (raw.includes("metadata")) expect(error.body?.upstreamMessage).toBe("api_key: ***.\nupstream details");
  });
  it.each(["k", "1", "ab"])("preserves ordinary token prose containing short credential %j", async key => {
    for (const message of [`token ${key} of 3`, `token ${key}-means`, "token limit", "key-value store", "token-based auth"]) {
      expect(redactProviderDetail(message, key)).toBe(message);
      const provider = new OpenAiProvider({ id: "fixture", baseUrl: "https://fixture.example", apiKey: key,
        defaultChatModel: "alias", fetchImpl: async () => new Response(JSON.stringify({ error: { message } }), { status: 401 }) });
      let caught: unknown;
      try { await complete(provider, mode); } catch (error) { caught = error; }
      expect(caught).toBeInstanceOf(OpenAiHttpError);
      const error = caught as OpenAiHttpError;
      expect(error.body?.message).toBe(message);
      expect(error.body?.text).toContain(JSON.stringify(message));
      expect(error.message).toContain(message);
      expect(inspect(error)).toContain(message);
      expect(error.stack).toContain(message);
    }
  });
  it.each(keys)("masks additional credential labels and quotes for %j", async key => {
    await checkPublicSurfaces(key, mode, [
      ...["tokens", "api_token", "auth_token", "refresh_token", "id_token", "password", "secret", "apikey", "API_KEY"]
        .flatMap(label => key.length <= 2
          ? label === "tokens" ? ["tokens K"] : [`${label}: K`, `${label}=K`]
          : [`${label}: K`, `${label} K`]),
      ...(key.length <= 2 ? [] : ["Authorization K"]), "authorization: Basic K", "Bearer: K",
      ...["`K`", "«K»", "<K>", "&lt;K&gt;"].flatMap(quoted => [`key ${quoted}`, `api_key: ${quoted}`]),
    ]);
  });
  it.each(keys)("masks decoded JSON whitespace for %j", async key => {
    for (const form of ["Incorrect API key provided: K.\nYou can find…", "api_key: K..\tinvalid", "token\tK expired", "bearer\nK", "key K.\u2003invalid"]) {
      const message = form.replace("K", key);
      const safe = form.replace("K", "***");
      for (const unicode of [false, true]) {
        const json = JSON.stringify({ error: { message } });
        const raw = unicode ? json.replaceAll(" ", "\\u0020").replaceAll("\\n", "\\u000a").replaceAll("\\t", "\\u0009") : json;
        const safeJson = unicode ? JSON.stringify(safe).replaceAll(" ", "\\u0020").replaceAll("\\n", "\\u000a").replaceAll("\\t", "\\u0009") : JSON.stringify(safe);
        const provider = new OpenAiProvider({ id: "fixture", baseUrl: "https://fixture.example", apiKey: key,
          defaultChatModel: "alias", fetchImpl: async () => new Response(raw, { status: 401 }) });
        let caught: unknown;
        try { await complete(provider, mode); } catch (error) { caught = error; }
        expect(caught).toBeInstanceOf(OpenAiHttpError);
        const error = caught as OpenAiHttpError;
        expect(error.body?.message, raw).toBe(safe);
        expect(error.body?.text, raw).toContain(safeJson);
        expect(error.message, raw).toContain(safeJson);
        expect(error.stack, raw).toContain(safeJson);
        expect(inspect(error), raw).not.toContain(message);
      }
    }
  });
  it.each(keys)("masks repeated trailing punctuation for %j", async key => {
    await checkPublicSurfaces(key, mode, repeatedPunctuation);
  });
  it.each(keys)("masks credential status hyphen suffixes for %j", async key => {
    await checkPublicSurfaces(key, mode, contexts.flatMap(context =>
      ["-expired", "-invalid now", "-revoked", "-disabled", "-inactive", ...(key.length <= 2 || key.length >= 8 ? ["-rotated later"] : []), ...(key.length >= 8 ? ["-means"] : [])]
        .map(suffix => `${context}${suffix}`)));
  });
  it.each(keys)("masks space-delimited token credentials for %j", async key => {
    await checkPublicSurfaces(key, mode, ["token K", "token K expired", "token: K expired", "token K-invalid now", 'token "K"']);
  });
  it.each(keys)("preserves ordinary provider prose for %j", async key => {
    for (const message of ["(1)", "must be 1", "a valid number", "only 1 is allowed",
      "Bearer authentication is required", "keyboard", "monkey"]) {
      const provider = new OpenAiProvider({ id: "fixture", baseUrl: "https://fixture.example", apiKey: key,
        defaultChatModel: "alias", fetchImpl: async () => new Response(JSON.stringify({ error: { message } }), { status: 401 }) });
      let caught: unknown;
      try { await complete(provider, mode); } catch (error) { caught = error; }
      expect(caught).toBeInstanceOf(OpenAiHttpError);
      const error = caught as OpenAiHttpError;
      expect(error.body?.message).toBe(message);
      expect(error.message).toContain(message);
      expect(error.stack).toContain(message);
      expect(inspect(error)).toContain(message);
    }
  });
});

it.each(keys)("masks structured access_token and credential fields for %j", key => {
  expect(redactProviderError({ access_token: key, credential: key, token: key }, key))
    .toEqual({ access_token: "***", credential: "***", token: "***" });
});
