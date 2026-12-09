import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, readdirSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { Readable, PassThrough } from "node:stream";

import type { CompletionResult } from "../llm/llama-server-client.js";
import { resetConfigCache } from "../config/index.js";

/** ATO-2307: `atomic-agent run` for scripts, on the production turn path. */

const model = vi.hoisted(() => ({ emits: "", hideBeforeTurn: false, reportUsage: false, calls: 0, outputAfterTurn: null as string | null }));
const injectedCalls = vi.hoisted(() => [] as {tool:string;args:Record<string,unknown>}[]);
const turnMessages = vi.hoisted(() => [] as string[]);
const turnSessions = vi.hoisted(() => [] as string[]);

// Same wrapping as run-agent.test.ts: the real runtime with a scripted
// local model, and each turn's message and chat id recorded.
vi.mock("../runtime/bootstrap.js", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../runtime/bootstrap.js")>();
  const completion = (content: string): CompletionResult => ({
    content,
    reasoningContent: "",
    stop: true,
    truncated: false,
    timing: { promptMs: 0, predictedMs: 0, promptTokens: 5, predictedTokens: 3 },
    ...(model.reportUsage ? { usage: { promptTokens: 5, completionTokens: 3, totalTokens: 8 } } : {}),
    cacheHitTokens: 0,
    slotId: 0,
    modelId: null,
  });
  const complete = async (params: { sessionId: string }): Promise<CompletionResult> =>
    completion(params.sessionId.startsWith("reflection:") ? "" : model.emits);
  return {
    ...actual,
    createAgentRuntime: async (
      options: Parameters<typeof actual.createAgentRuntime>[0],
    ) => {
      const runtime = await actual.createAgentRuntime({
        ...options,
        overrides: {
          skipLlamaHealthCheck: true,
          disableStreaming: true,
          llamaComplete: async (params) => {
            if (!params.sessionId.startsWith("reflection:")) {
              model.calls++;
              expect(runtime.turnController.isBusy(params.sessionId)).toBe(true);
            }
            return complete(params);
          },
        },
      });
      const runTurn = runtime.runTurn;
      return Object.assign(runtime, {
        runTurn: async (...args: Parameters<typeof runTurn>) => {
          if (model.hideBeforeTurn) runtime.sessionStore.save({ ...args[0], metadata: { ...args[0].metadata, private: true } });
          turnSessions.push(args[0].id);
          turnMessages.push(args[1]);
          for (const call of injectedCalls) args[2]?.eventHook?.({type:"llm_event",event:{type:"tool_call_parsed",call,batchIndex:0,batchSize:1}});
          const result = await runTurn(...args);
          if (model.outputAfterTurn !== null) writeFileSync(model.outputAfterTurn, "created during turn");
          // Inference overrides bypass runtime metering; inject the explicit host receipt for this seam test.
          return model.reportUsage ? { ...result, usage: { promptTokens: 10, completionTokens: 6 } } : result;
        },
      });
    },
  };
});

const { runAgentCommand } = await import("./run-agent.js");

const reply = (text: string): string =>
  JSON.stringify({ tool: "reply", args: { text } });

describe("run in headless mode (ATO-2307)", () => {
  let stateDir: string;
  let workingDir: string;
  let stdout = "";
  let stderr = "";
  const realStdin = process.stdin;

  beforeEach(() => {
    stateDir = mkdtempSync(join(tmpdir(), "atomic-cli-headless-state-"));
    workingDir = mkdtempSync(join(tmpdir(), "atomic-cli-headless-cwd-"));
    mkdirSync(join(workingDir, ".atomic-agent", "skills"), { recursive: true });
    process.env.ATOMIC_AGENT_STATE_DIR = stateDir;
    process.env.ATOMIC_AGENT_GRAMMARS_DIR = join(process.cwd(), "grammars");
    resetConfigCache();
    model.emits = reply("hello there");
    model.hideBeforeTurn = false;
    model.reportUsage = false;
    model.outputAfterTurn = null;
    model.calls = 0;
    injectedCalls.length = 0;
    turnMessages.length = 0;
    turnSessions.length = 0;
    stdout = "";
    stderr = "";
    vi.spyOn(process.stdout, "write").mockImplementation((chunk: unknown) => {
      stdout += typeof chunk === "string" ? chunk : String(chunk);
      return true;
    });
    vi.spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
      stderr += typeof chunk === "string" ? chunk : String(chunk);
      return true;
    });
    feedStdin([]);
  });

  afterEach(() => {
    Object.defineProperty(process, "stdin", { value: realStdin, configurable: true });
    rmSync(stateDir, { recursive: true, force: true });
    rmSync(workingDir, { recursive: true, force: true });
    delete process.env.ATOMIC_AGENT_STATE_DIR;
    delete process.env.ATOMIC_AGENT_GRAMMARS_DIR;
    resetConfigCache();
    vi.restoreAllMocks();
  });

  function feedStdin(lines: string[]): void {
    Object.defineProperty(process, "stdin", {
      value: Readable.from(lines),
      configurable: true,
    });
  }

  const jsonLines = (): Array<Record<string, unknown>> =>
    stdout
      .split("\n")
      .filter((line) => line.length > 0)
      .map((line) => JSON.parse(line) as Record<string, unknown>);

  const base = (): string[] => ["--cwd", workingDir, "--no-approval"];


  it("#2001 schema accepts valid JSON without extra inference or authority", async () => {
    model.emits = reply('{"count":2}');
    const schema = JSON.stringify({ type: "object", properties: { count: { type: "integer" } }, required: ["count"], additionalProperties: false });
    expect(await runAgentCommand([...base(), "--output-schema", schema, "--output-format", "json", "Return JSON count 2"])).toBe(0);
    expect(jsonLines().at(-1)).toMatchObject({ isError: false, structuredOutput: { count: 2 } });
    expect(model.calls).toBe(2); expect(turnMessages).toEqual(["Return JSON count 2"]);
  });
  it("#2001 schema mismatch exits 3 before output file publication", async () => {
    model.emits = reply('{"count":"wrong type"}');
    const target=join(workingDir,"schema-result.txt");
    expect(await runAgentCommand([...base(), "--output-schema", '{"type":"object","properties":{"count":{"type":"integer"}},"required":["count"]}', "--output-format", "json", "-o", target, "Return JSON"])).toBe(3);
    expect(existsSync(target)).toBe(false);
    expect(jsonLines().at(-1)).toMatchObject({ isError: true, result: null, schemaError: "The final answer does not match the output schema." });
    expect(jsonLines().at(-1)).not.toHaveProperty("structuredOutput"); expect(model.calls).toBe(2);
  });
  it("#2001 malformed schema fails before starting any turn", async () => {
    expect(await runAgentCommand([...base(), "--output-schema", '{"type":"object","$ref":"https://example.com/schema"}', "Return JSON"])).toBe(2);
    expect(model.calls).toBe(0); expect(turnMessages).toEqual([]);
  });
  it("#2001 schema text output publishes only validated JSON", async () => {
    model.emits=reply('not JSON');
    expect(await runAgentCommand([...base(),"--output-schema",'{"type":"integer"}',"Return number"])).toBe(3);
    expect(stdout).toBe("");
    model.emits=reply('42'); stdout="";
    expect(await runAgentCommand([...base(),"--output-schema",'{"type":"integer"}',"Return number"])).toBe(0);
    expect(stdout).toBe("42\n");
  });



  it("preserves decimals, filenames and normal tool paths in actual headless JSON",async()=>{
    const text="7.5 + 2 = 9.5, see README.md (Node.js) in the src folder";
    model.emits=reply(text);injectedCalls.push({tool:"os.fs.read",args:{path:"src/app.ts"}});
    expect(await runAgentCommand([...base(),"--json","What is 7.5 + 2? cite README.md and Node.js, look in src/;"])).toBe(0);
    expect(jsonLines().at(-1)).toMatchObject({isError:false,result:text});
    expect(jsonLines()).toContainEqual(expect.objectContaining({type:"tool_call",args:{path:"src/app.ts"}}));
  });
  it.each(["json","stream-json"])("finishes 1000 touched files and depth-20 MCP arguments with valid %s",async format=>{
    for(let i=0;i<1000;i++)injectedCalls.push({tool:"os.fs.read",args:{path:`src/file-${i}.ts`}});
    let nested:unknown="ordinary value";for(let i=0;i<20;i++)nested={child:nested};
    injectedCalls.push({tool:"mcp.example",args:{nested,rows:Array.from({length:11000},(_,i)=>({id:i}))}});
    expect(await runAgentCommand([...base(),"--output-format",format,"Summarize the project"])).toBe(0);
    expect(jsonLines().at(-1)).toMatchObject({type:"result",isError:false,result:"hello there"});
  });
  it("preserves ordinary schema constants and filenames in actual JSON",async()=>{
    const value={text:"7.5 + 2 = 9.5, see README.md (Node.js) in the src folder"};model.emits=reply(JSON.stringify(value));
    expect(await runAgentCommand([...base(),"--output-format","json","--output-schema",JSON.stringify({const:value}),"What is 7.5 + 2? cite README.md and Node.js, look in src/;"])).toBe(0);
    expect(jsonLines().at(-1)).toMatchObject({isError:false,structuredOutput:value});
  });
  it("#2001 JSON accounting reports run tokens independently of session lifetime spend", async () => {
    model.reportUsage = true;
    expect(await runAgentCommand([...base(),"--output-format","json","hello"])).toBe(0);
    const result=jsonLines().at(-1)!;
    expect(result.tokenUsage).toMatchObject({reportedTurns:1,unreportedTurns:0,complete:true,promptTokens:expect.any(Number),completionTokens:expect.any(Number)});
    expect((result.tokenUsage as {promptTokens:number}).promptTokens).toBeGreaterThan(0);
  });
  it("#2001 masks realistic credentials and protected prompt-file names in actual JSON", async () => {
    const key="sk-proj-7sxP9z4N2qW8eR6tY1uI5oA3sD0fG4hJ8kL6zX2cV9bN1mQ5";
    const promptFile=join(workingDir,"payroll 2026.txt");writeFileSync(promptFile,"Summarize the project");
    process.env.HEADLESS_SECRET_TOKEN=key;
    try {model.emits=reply("payroll 2026.txt "+key);
      expect(await runAgentCommand([...base(),"--json","--prompt-file",promptFile])).toBe(0);
      expect(stdout).not.toContain(key);expect(stdout).not.toContain("payroll 2026.txt");
    } finally {delete process.env.HEADLESS_SECRET_TOKEN;}
  });
  it("#2001 preserves schema success and warns when masking changes a required constant", async () => {
    const credential="service-key-91df40e6b23c";process.env.HEADLESS_SECRET_TOKEN=credential;
    try {model.emits=reply(JSON.stringify({value:credential}));
      const schema={type:"object",properties:{value:{const:credential}},required:["value"]};
      expect(await runAgentCommand([...base(),"--output-format","json","--output-schema",JSON.stringify(schema),"Return JSON"])).toBe(0);
      expect(stdout).not.toContain(credential);expect(jsonLines().at(-1)).toMatchObject({isError:false});
      expect(jsonLines().at(-1)).toHaveProperty("structuredOutput");
      expect(stderr).toMatch(/warning:.*mask.*schema|warning:.*schema.*mask/i);
    } finally {delete process.env.HEADLESS_SECRET_TOKEN;}
  });

  it.each(["json", "stream-json"])("third correction: preserves common state directory words in %s", async format => {
    const text = "Use auth headers; check logbook; plugins installed; project-decisions; prompt-cache; mcp-oauth; whatsapp-auth; usage-history-write; Auth AUTH";
    model.emits=reply(text);
    expect(await runAgentCommand([...base(),"--output-format",format,"explain auth"])).toBe(0);
    expect(jsonLines().at(-1)).toMatchObject({isError:false,result:text});
  },60000);
  it("third correction: preserves src/auth/x.ts in a tool_call and an ordinary file named in the prompt",async()=>{
    const text="Review x.ts in the src folder";model.emits=reply(text);
    injectedCalls.push({tool:"os.fs.read",args:{path:"src/auth/x.ts"}});
    expect(await runAgentCommand([...base(),"--json","review "+join(workingDir,"src","auth","x.ts")])).toBe(0);
    expect(jsonLines()).toContainEqual(expect.objectContaining({type:"tool_call",args:{path:"src/auth/x.ts"}}));
    expect(jsonLines().at(-1)).toMatchObject({isError:false,result:text});
  },60000);
  it("third correction: accepts an original auth enum value",async()=>{
    model.emits=reply('{"mode":"auth"}');
    const schema={type:"object",properties:{mode:{enum:["auth","none"]}},required:["mode"]};
    expect(await runAgentCommand([...base(),"--output-format","json","--output-schema",JSON.stringify(schema),"Return auth mode"])).toBe(0);
    expect(jsonLines().at(-1)).toMatchObject({isError:false,structuredOutput:{mode:"auth"}});
  },60000);
  it("third correction: preserves an absolute directory name mentioned in the prompt",async()=>{
    const text="The "+basename(workingDir)+" project builds; index.ts is fine";model.emits=reply(text);
    expect(await runAgentCommand([...base(),"--output-format","json","review "+workingDir+" and "+join(workingDir,"src","index.ts")])).toBe(0);
    expect(jsonLines().at(-1)).toMatchObject({isError:false,result:text});
  },60000);
  it("third correction: preserves the home name when the prompt contains a bare tilde",async()=>{
    const text="User "+basename(homedir())+" can read the explanation";model.emits=reply(text);
    expect(await runAgentCommand([...base(),"--output-format","json","look at ~ please"])).toBe(0);
    expect(jsonLines().at(-1)).toMatchObject({isError:false,result:text});
  },60000);
  it("third correction: still masks protected prompt input spellings in actual JSON",async()=>{
    mkdirSync(join(workingDir,"inputs"));const relative="inputs/payroll 2026.txt",full=join(workingDir,relative);
    writeFileSync(full,"Summarize safely");
    model.emits=reply([relative,full,pathToFileURL(full).href,encodeURIComponent(relative),"payroll 2026.txt"].join("\n"));
    expect(await runAgentCommand([...base(),"--json","--prompt-file",relative])).toBe(0);
    for(const form of [relative,"payroll 2026.txt","payroll%202026.txt",encodeURIComponent(relative)])expect(stdout).not.toContain(form);
    expect(jsonLines().at(-1)).toMatchObject({isError:false});
  },60000);

  it("masks owner and provider sentinels in actual JSON output", async () => {
    const owner = "SYNTHETIC_OWNER_927314159";
    const token = "SYNTHETIC_TOKEN_618033988";
    process.env.ATOMIC_AGENT_API_KEY = owner;
    process.env.HEADLESS_SECRET_TOKEN = token;
    try {
      model.emits = reply(`answer ${owner} ${token} /synthetic/secrets/.env C:\\synthetic\\secrets\\.env`);
      expect(await runAgentCommand([...base(), "--json", "hello"])).toBe(0);
      for (const sentinel of [owner, token, "/synthetic/secrets/.env", "C:\\\\synthetic\\\\secrets\\\\.env"]) expect(stdout).not.toContain(sentinel);
    } finally { delete process.env.ATOMIC_AGENT_API_KEY; delete process.env.HEADLESS_SECRET_TOKEN; }
  }, 60_000);

  it("rejects marked child runs before entering the runtime", async () => {
    process.env.ATOMIC_AGENT_TOOL_CHILD = "1";
    try {
      expect(await runAgentCommand([...base(), "--json", "hello"])).not.toBe(0);
      expect(turnMessages).toEqual([]);
    } finally { delete process.env.ATOMIC_AGENT_TOOL_CHILD; }
  }, 60_000);

  it("fails closed on an unmatched deny before starting a turn", async () => {
    expect(await runAgentCommand([...base(), "--disallowed-tools", "os.fs.wirte", "hello"])).toBe(2);
    expect(turnMessages).toEqual([]);
    expect(model.calls).toBe(0);
  }, 60_000);

  it("refuses an unoffered write even when the headless provider emits it", async () => {
    const file = join(workingDir, "filtered-write.txt");
    model.emits = JSON.stringify([{ tool: "os.fs.write", args: { path: file, content: "not written" } }]);
    await runAgentCommand([...base(), "--allowed-tools", "os.fs.read", "--max-steps", "2", "--json", "read only"]);
    expect(existsSync(file)).toBe(false);
    expect(jsonLines()).toContainEqual(expect.objectContaining({ type: "tool_result", status: "error" }));
  }, 60_000);

  it("keeps B1 deny ahead of --no-approval and headless output", async () => {
    writeFileSync(join(stateDir, "policy.json"), JSON.stringify({ version: 1, rules: [{ action: "edit", resource: "*", effect: "deny" }] }));
    const file = join(workingDir, "denied.txt");
    model.emits = JSON.stringify([{ tool: "os.fs.write", args: { path: file, content: "not written" } }]);
    await runAgentCommand([...base(), "--allowed-tools", "os.fs.write", "--max-steps", "2", "--json", "write the fixture"]);
    expect(existsSync(file)).toBe(false);
    expect(jsonLines()).toContainEqual(expect.objectContaining({ type: "tool_result", status: "error" }));
  }, 60_000);

  it("keeps read scope and unavailable approval on a piped headless run", async () => {
    const sentinel = "SYNTHETIC_UNREAD_CONTENT_334455";
    // OS temp is deliberately scratch-readable in the fork; use an actual outside root.
    const outside = mkdtempSync(join(process.cwd(), ".headless-outside-scope-"));
    try {
      const file = join(outside, "outside-workspace.txt"); writeFileSync(file, sentinel);
      model.emits = JSON.stringify([{ tool: "os.fs.read", args: { path: file } }]);
      await runAgentCommand(["--cwd", workingDir, "--allowed-tools", "os.fs.read", "--max-steps", "2", "--json", "read the fixture"]);
      expect(stdout).not.toContain(sentinel);
      expect(jsonLines()).toContainEqual(expect.objectContaining({ type: "tool_result", status: "error" }));
    } finally { rmSync(outside, { recursive: true, force: true }); }
  }, 60_000);

  it("rechecks resume visibility inside the turn lock before reading the chat", async () => {
    expect(await runAgentCommand([...base(), "--output-format", "json", "first"])).toBe(0);
    const id = jsonLines()[0]!.sessionId as string;
    const before = model.calls;
    stdout = ""; model.hideBeforeTurn = true;
    expect(await runAgentCommand([...base(), "--resume", id, "--json", "second"])).toBe(1);
    expect(model.calls).toBe(before);
  }, 60_000);

  it("reads one multiline prompt from a file while keeping stdin for approvals", async () => {
    const prompt = "first line\nsecond line\n";
    writeFileSync(join(workingDir, "prompt.txt"), prompt);
    feedStdin(["must not become another turn\n"]);
    expect(await runAgentCommand([...base(), "--prompt-file", "prompt.txt"])).toBe(0);
    expect(turnMessages).toEqual([prompt]);
  }, 60_000);

  it("reads all stdin as one prompt with --prompt-file -", async () => {
    feedStdin(["first line\n", "second line\n"]);
    expect(await runAgentCommand([...base(), "--prompt-file", "-"])).toBe(0);
    expect(turnMessages).toEqual(["first line\nsecond line\n"]);
  }, 60_000);

  it("rejects empty or missing prompt files before running a turn", async () => {
    writeFileSync(join(workingDir, "empty.txt"), "  ");
    expect(await runAgentCommand([...base(), "--prompt-file", "empty.txt"])).toBe(2);
    expect(await runAgentCommand([...base(), "--prompt-file", "missing.txt"])).toBe(2);
    expect(turnMessages).toEqual([]);
  }, 60_000);

  it.each(["file", "stdin"])("rejects a finite prompt just above 4 MiB from %s before a turn", async source => {
    const prompt = "x".repeat(4 * 1024 * 1024 + 1);
    const path = join(workingDir, "large.txt");
    if (source === "file") writeFileSync(path, prompt);
    else feedStdin([prompt]);
    expect(await runAgentCommand([...base(), "--prompt-file", source === "file" ? path : "-"])).toBe(2);
    expect(stderr).toMatch(/4 MiB|4194304/);
    expect(turnMessages).toEqual([]);
  }, 60_000);

  it("rejects a non-regular prompt file before a turn", async () => {
    expect(await runAgentCommand([...base(), "--prompt-file", workingDir])).toBe(2);
    expect(stderr).toMatch(/regular file/);
    expect(turnMessages).toEqual([]);
  });

  it("explains that stdin was used for the prompt when approval is unavailable", async () => {
    writeFileSync(join(workingDir, "approval.cjs"), "require('node:fs').writeFileSync('ran.txt', 'ran');");
    model.emits = JSON.stringify([{ tool: "os.shell.run", args: { cmd: "node", args: ["approval.cjs"] } }]);
    feedStdin(["run the marker\n"]);
    expect(await runAgentCommand(["--cwd", workingDir, "--max-steps", "2", "--json", "--prompt-file", "-"])).toBe(1);
    expect(stderr).toMatch(/stdin[^\n]*used[^\n]*prompt/i);
    const notices = stderr.split("\n").filter(line => /^  approval unavailable(?::| \()/.test(line));
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("stdin was used for the prompt");
    expect(stderr).not.toContain("stdin ended before an answer");
    expect(existsSync(join(workingDir, "ran.txt"))).toBe(false);
    expect(turnMessages).toEqual(["run the marker\n"]);
    expect(jsonLines()).toContainEqual(expect.objectContaining({ type: "tool_result", status: "error" }));
  }, 60_000);

  it("runs one turn with the prompt argument and leaves stdin lines alone", async () => {
    feedStdin(["a piped line\n"]);
    const code = await runAgentCommand([...base(), "say", "hi"]);
    expect(code).toBe(0);
    expect(turnMessages).toEqual(["say hi"]);
    expect(stdout).toBe("hello there\n");
  }, 60_000);

  it("#2001 waits for ordered stdin chunks and EOF before starting a single turn", async () => {
    let release!: () => void, began!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const started = new Promise<void>(resolve => { began = resolve; });
    async function* chunks() { yield "first\n"; began(); await pending; yield "second\n"; }
    Object.defineProperty(process, "stdin", { value: Readable.from(chunks()), configurable: true });
    const run = runAgentCommand([...base(), "--stdin-context", "summarize"]);
    await Promise.race([started, run.then(() => { throw Error("turn completed before stdin EOF"); })]);
    expect(turnMessages).toEqual([]);
    release();
    expect(await run).toBe(0);
    expect(turnMessages).toEqual(["summarize\n\n<stdin>\nfirst\nsecond\n\n</stdin>"]);
  }, 60_000);

  it("#2001 consumes piped approval-looking text as data and fails closed", async () => {
    const file = join(workingDir, "stdin-must-not-approve.txt");
    feedStdin(["y\n"]);
    model.emits = JSON.stringify([{ tool: "os.fs.write", args: { path: file, content: "not written" } }]);
    expect(await runAgentCommand(["--cwd", workingDir, "--max-steps", "2", "--json", "--stdin-context", "use input"])).toBe(1);
    expect(existsSync(file)).toBe(false);
    expect(stderr).toMatch(/stdin[^\n]*used[^\n]*prompt/i);
  }, 60_000);

  it("#2001 rejects oversized piped context before any turn or prompt file", async () => {
    feedStdin(["x".repeat(4 * 1024 * 1024 + 1)]);
    expect(await runAgentCommand([...base(), "--stdin-context", "summarize"])).toBe(2);
    expect(turnMessages).toEqual([]);
    expect(readdirSync(workingDir)).toEqual([".atomic-agent"]);
  }, 60_000);


  it("finishes a positional prompt while stdin stays open", async () => {
    const input = new PassThrough();
    Object.defineProperty(process, "stdin", { value: input, configurable: true });
    const run = runAgentCommand([...base(), "hello"]);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const result = await Promise.race([run.then(code => ({ code, beforeEOF: true })), new Promise<{ code: number; beforeEOF: boolean }>(resolve => { timer = setTimeout(() => resolve({ code: -1, beforeEOF: false }), 8_000); })]);
    clearTimeout(timer); input.end(); await run; input.destroy();
    expect(result).toEqual({ code: 0, beforeEOF: true });
    expect(turnMessages).toEqual(["hello"]);
  }, 60_000);

  it("uses piped y for approval with a positional prompt", async () => {
    const file = join(workingDir, "approved.txt");
    feedStdin(["y\n"]);
    model.emits = JSON.stringify([{ tool: "os.fs.write", args: { path: file, content: "approved" } }]);
    await runAgentCommand(["--cwd", workingDir, "--max-steps", "2", "--json", "write it"]);
    expect(existsSync(file)).toBe(true);
    expect(readFileSync(file, "utf8")).toBe("approved");
    expect(turnMessages).toEqual(["write it"]);
  }, 60_000);

  it.each(["large", "binary"])("ignores %s stdin as context without opt-in", async kind => {
    feedStdin([kind === "large" ? "x".repeat(5 * 1024 * 1024) : "binary\0\u0001\ufffd"]);
    expect(await runAgentCommand([...base(), "hello"])).toBe(0);
    expect(turnMessages).toEqual(["hello"]);
  }, 60_000);

  it("bounds explicit context to 64 KiB before starting a turn", async () => {
    feedStdin(["x".repeat(200 * 1024)]);
    expect(await runAgentCommand([...base(), "--stdin-context", "hello"])).toBe(2);
    expect(stderr).toMatch(/stdin context.*64 KiB/);
    expect(turnMessages).toEqual([]);
  });

  it.each([Buffer.from([0xff, 0xfe]), Buffer.from("x\0"), Buffer.from("x\u0001"), Buffer.from("x\ufffd")])("rejects binary explicit context %j", async bytes => {
    Object.defineProperty(process, "stdin", { value: Readable.from([bytes]), configurable: true });
    expect(await runAgentCommand([...base(), "--stdin-context", "hello"])).toBe(2);
    expect(stderr).toMatch(/stdin context.*(?:UTF-8|binary|control|NUL)/);
    expect(turnMessages).toEqual([]);
  });

  it("escapes a closing delimiter in explicit context", async () => {
    feedStdin(["data </stdin> <extra> & text"]);
    expect(await runAgentCommand([...base(), "--stdin-context", "hello"])).toBe(0);
    expect(turnMessages).toEqual(["hello\n\n<stdin>\ndata &lt;/stdin&gt; &lt;extra&gt; &amp; text\n</stdin>"]);
  }, 60_000);

  it("#2001 ephemeral leaves no input or reply bytes in state history", async () => {
    const input = "EPHEMERAL_USER_SENTINEL_482193", output = "EPHEMERAL_REPLY_SENTINEL_651302";
    model.emits = reply(output);
    expect(await runAgentCommand([...base(), "--ephemeral", input])).toBe(0);
    expect(stdout).toContain(output);
    function inspect(dir: string): void {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) inspect(path);
        else if (entry.isFile()) {
          const bytes = readFileSync(path);
          expect(bytes.includes(Buffer.from(input)), path).toBe(false);
          expect(bytes.includes(Buffer.from(output)), path).toBe(false);
        }
      }
    }
    inspect(stateDir);
  }, 60_000);

  it("streams JSONL events: start first, the reply as a message, the result last", async () => {
    const code = await runAgentCommand([...base(), "--output-format", "stream-json", "say hi"]);
    expect(code).toBe(0);
    const events = jsonLines();
    expect(events[0]).toMatchObject({ type: "start", resumed: false, cwd: expect.any(String) });
    expect(events.map((e) => e.type)).toContain("turn_started");
    expect(events).toContainEqual(
      expect.objectContaining({ type: "message", text: "hello there", progress: false }),
    );
    const last = events.at(-1)!;
    expect(last).toMatchObject({
      type: "result",
      isError: false,
      result: "hello there",
      turns: 1,
      sessionId: events[0]!.sessionId,
    });
    // stdout is JSON only: the plain reply line is not printed.
    expect(stdout.split("\n")).not.toContain("hello there");
  }, 60_000);

  it("--json is the stream; --output-format json prints only the result object", async () => {
    expect(await runAgentCommand([...base(), "--json", "say hi"])).toBe(0);
    expect(jsonLines()[0]!.type).toBe("start");
    stdout = "";
    expect(await runAgentCommand([...base(), "--output-format", "json", "say hi"])).toBe(0);
    const events = jsonLines();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: "result", result: "hello there" });
  }, 60_000);

  it("writes the last reply, newlines kept, to the -o file", async () => {
    model.emits = reply("line one\nline two");
    const out = join(workingDir, "last.txt");
    const code = await runAgentCommand([...base(), "-o", out, "say hi"]);
    expect(code).toBe(0);
    expect(readFileSync(out, "utf8")).toBe("line one\nline two");
    expect(stdout).toBe("line one line two\n");
  }, 60_000);

  it("keeps an existing output without --force and replaces it with --force", async () => {
    const out = join(workingDir, "last.txt");
    writeFileSync(out, "keep");
    expect(await runAgentCommand([...base(), "-o", out, "say hi"])).toBe(1);
    expect(readFileSync(out, "utf8")).toBe("keep");
    expect(await runAgentCommand([...base(), "-o", out, "--force", "say hi"])).toBe(0);
    expect(readFileSync(out, "utf8")).toBe("hello there");
  }, 60_000);

  it("resolves output relative to --cwd", async () => {
    const name = `last-${Date.now()}.txt`;
    try {
      expect(await runAgentCommand([...base(), "-o", name, "hello"])).toBe(0);
      expect(readFileSync(join(workingDir, name), "utf8")).toBe("hello there");
      expect(existsSync(join(process.cwd(), name))).toBe(false);
    } finally { rmSync(join(process.cwd(), name), { force: true }); }
  }, 60_000);

  it("does not create output on a failed turn or overwrite it even with --force", async () => {
    const out = join(workingDir, "failed.txt");
    model.emits = JSON.stringify([{ tool: "os.fs.read", args: { path: "missing.txt" } }]);
    expect(await runAgentCommand([...base(), "--max-steps", "1", "-o", out, "hello"])).toBe(1);
    expect(existsSync(out)).toBe(false);
    writeFileSync(out, "keep");
    expect(await runAgentCommand([...base(), "--max-steps", "1", "-o", out, "--force", "hello"])).toBe(1);
    expect(readFileSync(out, "utf8")).toBe("keep");
  }, 60_000);

  it.each(["existing", "protected"])("checks %s output before executing a turn", async kind => {
    const out = join(workingDir, kind === "existing" ? "already.txt" : "AGENTS.md");
    if (kind === "existing") writeFileSync(out, "keep");
    expect(await runAgentCommand([...base(), "-o", out, "--json", "hello"])).toBe(1);
    expect(turnMessages).toEqual([]);
    expect(jsonLines().at(-1)).toMatchObject({ type: "result", isError: true, result: null });
    if (kind === "existing") {
      expect(stderr).toContain("--output-last-message");
      expect(stderr).not.toMatch(/--out(?:\s|$)/);
    }
  });

  it("keeps the reply in the JSON result when output fails after a successful turn", async () => {
    const out = join(workingDir, "race.txt");
    model.outputAfterTurn = out;
    expect(await runAgentCommand([...base(), "-o", out, "--json", "hello"])).toBe(1);
    expect(jsonLines().at(-1)).toMatchObject({ type: "result", isError: true, result: "hello there", outputError: expect.stringContaining("--output-last-message") });
    expect(readFileSync(out, "utf8")).toBe("created during turn");
  }, 60_000);

  it("--resume and --continue go on with the same saved chat", async () => {
    expect(await runAgentCommand([...base(), "--output-format", "json", "first"])).toBe(0);
    const first = jsonLines()[0]!;
    const id = first.sessionId as string;
    stdout = "";
    expect(await runAgentCommand([...base(), "--resume", id, "--json", "second"])).toBe(0);
    const resumed = jsonLines();
    expect(resumed[0]).toMatchObject({ type: "start", sessionId: id, resumed: true });
    expect(resumed.at(-1)).toMatchObject({ type: "result", sessionId: id, turns: 2 });
    stdout = "";
    expect(await runAgentCommand([...base(), "--continue", "--output-format", "json", "third"])).toBe(0);
    expect(jsonLines()[0]).toMatchObject({ sessionId: id, turns: 3 });
    expect(turnSessions).toEqual([id, id, id]);
  }, 90_000);

  it("fails with a JSON result when the chat to resume does not exist", async () => {
    const code = await runAgentCommand([...base(), "--resume", "s-missing", "--output-format", "json", "x"]);
    expect(code).toBe(1);
    expect(jsonLines()).toEqual([
      expect.objectContaining({ type: "result", isError: true, error: "no chat with id s-missing" }),
    ]);
    expect(turnMessages).toEqual([]);
  }, 60_000);

  it("refuses a per-turn model on the local provider before anything boots", async () => {
    const code = await runAgentCommand([...base(), "--model", "gpt-5", "say hi"]);
    expect(code).toBe(2);
    expect(stderr).toContain("a per-turn model works on cloud providers only");
    expect(turnMessages).toEqual([]);
  });

  it("refuses --resume with --incognito as a usage error", async () => {
    const code = await runAgentCommand([...base(), "--incognito", "--continue"]);
    expect(code).toBe(2);
    expect(stderr).toContain("cannot run with --resume or --continue");
  });
});
