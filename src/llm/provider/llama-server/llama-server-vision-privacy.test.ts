import { afterEach, describe, expect, it, vi } from "vitest";
import type { LlamaServerClient } from "../../llama-server-client.js";
import { PLAIN_INSTRUCT_PROFILE } from "../../model-profile.js";
import { resetPrivacyVaults, setPrivacyShieldEnabled } from "../../../privacy/index.js";
import { OpenAiProvider } from "../openai/openai-provider.js";
import { LlamaServerProvider } from "./llama-server-provider.js";

afterEach(() => { resetPrivacyVaults(); setPrivacyShieldEnabled(false); });
const image = { id: 1, bytes: new Uint8Array([0xff, 0xd8, 0xff]), mimeType: "image/jpeg" };
function fixture(url: string, mode: "on" | "off" | "auto", kind = "llama-server") {
  const bodies: string[] = [];
  const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
    const body = String(init?.body); bodies.push(body);
    const parsed = JSON.parse(body) as { messages: Array<{ content: Array<{ type: string; text?: string }> }> };
    const text = parsed.messages[0]!.content.filter(part => part.type === "text").at(-1)!.text;
    await Promise.resolve();
    return new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), { headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  const provider = kind === "llama-server" ? new LlamaServerProvider({} as LlamaServerClient, {
    baseUrlOverride: url, privacyShield: mode, getProfile: () => PLAIN_INSTRUCT_PROFILE,
    visionEnabledByConfig: true, visionAutoDetect: false, maxImageBytes: 1000, maxImagesPerCall: 2, requestTimeoutMs: 1000, fetchImpl: send,
  }) : new OpenAiProvider({ id: "compatible", baseUrl: url, defaultChatModel: "vision", supportsVision: true, privacy: { shield: mode }, apiKey: "", fetchImpl: send });
  return { bodies, describe: (prompt: string) => provider.describeImage({ prompt, images: [image] }) };
}

describe("llama-server and compatible image prompt Shield parity", () => {
  for (const kind of ["llama-server", "openai-compatible"]) {
    it.each([
      ["http://203.0.113.9:9000", "auto", true],
      ["http://127.0.0.1:9000", "on", true],
      ["http://192.168.1.25:9000", "auto", false],
      ["http://203.0.113.9:9000", "off", false],
    ] as const)(`${kind} protects %s in %s mode (masked=%s)`, async (url, mode, masked) => {
      setPrivacyShieldEnabled(true); const f = fixture(url, mode, kind);
      expect((await f.describe("person@example.test")).text).toBe("person@example.test");
      expect(f.bodies[0]!.includes("person@example.test")).toBe(!masked);
      expect(f.bodies[0]!.includes("[EMAIL_1]")).toBe(masked);
    });
  }

  it("isolates concurrent llama image archives and never restores a stale placeholder", async () => {
    setPrivacyShieldEnabled(true); const f = fixture("http://203.0.113.9:9000", "auto");
    const results = await Promise.all([f.describe("alice@example.test"), f.describe("bob@example.test")]);
    expect(results.map(result => result.text)).toEqual(["alice@example.test", "bob@example.test"]);
    for (const body of f.bodies) { expect(body).toContain("[EMAIL_1]"); expect(body).not.toContain("@example.test"); }
    expect((await f.describe("[EMAIL_1]")).text).toBe("[EMAIL_1]");
  });
});
