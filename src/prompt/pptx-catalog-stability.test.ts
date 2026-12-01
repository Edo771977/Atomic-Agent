import { describe, expect, it } from "vitest";
import { PRE_W16_W18_TOOL_DESCRIPTORS } from "../llm/grammar/fixtures/pre-w16-w18-tool-descriptors.js";
import { buildOpenAiChatBody } from "../llm/provider/openai/openai-build-body.js";
import { descriptorsToOpenAiTools } from "../llm/provider/openai/openai-tool-call-adapter.js";
import { createEmptySessionState } from "../session/session-state.js";
import { buildPrompt } from "./build-prompt.js";
import type { ToolDescriptor } from "./stable-prefix.js";
import { DEFAULT_TOOL_DESCRIPTORS } from "./tool-descriptors.js";
import { buildGrammar, buildGrammarForTools, grammarToolNames } from "../llm/grammar/build-grammar.js";
import { gbnfAccepts } from "../llm/grammar/gbnf-test-helpers.js";
import { PLAIN_INSTRUCT_PROFILE } from "../llm/model-profile.js";
import { parseDeckSpec } from "../tools/os/pptx/pptx-spec.js";
import { applyStrictToolArgs } from "../llm/grammar/strict-tool-args.js";

const legacy = PRE_W16_W18_TOOL_DESCRIPTORS.find(tool => tool.name === "os.fs.write_pptx")!;
const current = DEFAULT_TOOL_DESCRIPTORS.find(tool => tool.name === "os.fs.write_pptx")!;
const layouts = ["title", "bullets", "two-column", "quote", "big-number", "image-full", "chart", "section", "comparison", "timeline", "table"];

/** Explicit expected W18 delta, independent of the production PPTX contract constants. */
function expectedCurrent(): ToolDescriptor {
  const schema = structuredClone(legacy.argsJsonSchema!);
  const properties = schema.properties as Record<string, { items: { properties: Record<string, unknown> } }>;
  properties.slides!.items.properties.layout = { type: "string", enum: layouts };
  return {
    ...legacy,
    summary: "Create an editable PowerPoint .pptx deck (may require approval): per slide a title, bullets, at most one of a png/jpg/gif image path, a table (rows, first row = header) or a chart (column, bar, line, pie), and speaker notes. Layout is picked from content (a title that is one figure like '42%' becomes a big number, a quoted title a quote, a title-only slide after the first a section header, two top-level bullets with sub-points a comparison, 3-6 bullets like '2024: Launch' a timeline, a table with at most 2 bullets a full-width table, 7+ bullets two columns, a lone image full width); bullets that do not fit move to the notes. Numbers and quotes only from the user's own sources, never invented. Use it instead of scripts or pandoc for presentations.",
    argsSchema: legacy.argsSchema.replace("notes?: string }[]", 'notes?: string, layout?: "title" | "bullets" | "two-column" | "quote" | "big-number" | "image-full" | "chart" | "section" | "comparison" | "timeline" | "table" /* omit to auto-pick */ }[]'),
    argsJsonSchema: schema,
    compact: {
      ...legacy.compact,
      summary: "Create an editable .pptx deck: per slide title, bullets, an image, table or chart, notes, optional layout (auto-picked; overflow goes to notes). Numbers and quotes only from the user's sources (may require approval).",
    },
  };
}

const session = { ...createEmptySessionState({ id: "pptx-current-contract", workingDir: "/work" }),
  turns: [{ kind: "user" as const, text: "Make the slides from my supplied figures.", at: 1 }] };
const capabilities = { platform: "linux", arch: "x64", browserChannel: "chrome", workingDir: "/work",
  hasClipboard: false, hasWmctrl: false, hasNotifications: false } as const;

describe("current PPTX catalog contract (separate from the historical W10 golden)", () => {
  it("keeps new layout values inside the existing tool and array-root grammar", async () => {
    const grammar = buildGrammarForTools(await buildGrammar(PLAIN_INSTRUCT_PROFILE), [current.name, "reply"]);
    expect(current.name).toBe(legacy.name);
    expect(grammarToolNames(grammar)?.filter(name => name.startsWith(current.name))).toEqual([current.name]);
    const strict = applyStrictToolArgs(grammar, [{ name: current.name, schema: current.argsJsonSchema }]);
    for (const layout of layouts.slice(7)) {
      const args = { path: "test.pptx", slides: [{ title: "Inert fixture", layout }] };
      const call = { tool: current.name, args };
      for (const variant of [grammar, strict]) {
        expect(gbnfAccepts(variant, "root", JSON.stringify([call]))).toBe(true);
        expect(gbnfAccepts(variant, "root", JSON.stringify(call))).toBe(false);
      }
      expect(parseDeckSpec(args).slides[0]!.layout).toBe(layout);
    }
  });
  it("changes only the approved summary, args layout schema and compact summary", () => {
    expect(current).toEqual(expectedCurrent());
    expect(current.summary).not.toBe(legacy.summary);
    expect(current.argsSchema).not.toBe(legacy.argsSchema);
  });

  it.each([false, true])("keeps current prefix bytes and OpenAI wire stable with compact=%s", compactPrompt => {
    // Isolate this tool's static contract: future unrelated catalog additions
    // such as conversation.history must not rebaseline either historical test.
    const options = { capabilities, skillCatalog: [], compactPrompt };
    const built = buildPrompt({ ...options, session, toolDescriptors: [current] });
    const expected = buildPrompt({ ...options, session, toolDescriptors: [expectedCurrent()] });
    expect(Buffer.from(built.text)).toEqual(Buffer.from(expected.text));
    expect(Buffer.from(built.stablePrefix)).toEqual(Buffer.from(expected.stablePrefix));
    expect(built.stablePrefix).not.toBe(buildPrompt({ ...options, session, toolDescriptors: [legacy] }).stablePrefix);
    const later = { ...session, turns: [...session.turns, { kind: "user" as const, text: "Next turn.", at: 2 }] };
    const laterPrompt = buildPrompt({ ...options, session: later, toolDescriptors: [current] });
    expect(laterPrompt.stablePrefix).toBe(built.stablePrefix);

    const wire = () => buildOpenAiChatBody({ prompt: built.text, messages: built.messages,
      tools: descriptorsToOpenAiTools([current]) }, "fixture", false);
    const expectedWire = buildOpenAiChatBody({ prompt: expected.text, messages: expected.messages,
      tools: descriptorsToOpenAiTools([expectedCurrent()]) }, "fixture", false);
    expect(JSON.stringify(wire())).toBe(JSON.stringify(expectedWire));
    const laterWire = buildOpenAiChatBody({ prompt: laterPrompt.text, messages: laterPrompt.messages,
      tools: descriptorsToOpenAiTools([current]) }, "fixture", false);
    expect(JSON.stringify(laterWire.tools)).toBe(JSON.stringify(wire().tools));
    expect((laterWire.messages as unknown[])[0]).toEqual((wire().messages as unknown[])[0]);
  });

  it("keeps the PPTX wire name and layout enum, without enabling strict nested tools", () => {
    const plain = descriptorsToOpenAiTools([current]).find(tool =>
      (tool.function as { name?: string }).name === "os__fs__write_pptx")!;
    const strict = descriptorsToOpenAiTools([current], { strict: true }).find(tool =>
      (tool.function as { name?: string }).name === "os__fs__write_pptx")!;
    expect(JSON.stringify(strict)).toBe(JSON.stringify(plain));
    expect(plain.function).not.toHaveProperty("strict");
    expect(plain.function).toMatchObject({ name: "os__fs__write_pptx", parameters: expectedCurrent().argsJsonSchema });
  });
});
