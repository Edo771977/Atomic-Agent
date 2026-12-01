import { readRecipeFile, readRecipeStdin } from "./recipe-input.js";
import { AGENT_TOOL_CHILD_ENV } from "../sandbox/command-env.js";

import {
  checkRecipe,
  parseRecipe,
  parseRecipeLink,
  recipeToLink,
  escapeRecipeTerminalText,
  type RecipeCheckResult,
  type RecipeParseResult,
} from "../recipes/index.js";

/**
 * ATO-1070 — `atag recipe check|link`: look at a recipe before it is used,
 * and turn a recipe file into the `atomicagent://recipe/open` link the
 * desktop opens. Read-only: nothing is run, sent or downloaded. A web
 * address is refused on purpose: a v1 recipe travels inside its link, so
 * there is nothing to fetch.
 */
const HELP = [
  "Usage:",
  "  atomic-agent recipe check <file|-|atomicagent://recipe/open?...> [--json]",
  "  atomic-agent recipe link <file|->",
  "",
  "A recipe is a shareable task: a title, an optional description, the task text",
  "with {{key}} placeholders, and up to 16 params, as YAML or JSON. Opening one puts",
  "the filled text into a new chat; you send it yourself. A recipe cannot choose the",
  "model, tools, MCP servers, skills or permissions.",
  "",
  "check   Validates the recipe and scans its text (download-and-run, secret theft,",
  "        prompt injection, invisible characters), then says what it will do.",
  "        \"ok\" means no known risky pattern was found, not that the recipe is",
  "        safe: read the text before you send it.",
  "        Exit 0 for ok or caution, 1 for an invalid or dangerous recipe.",
  "        --json prints {ok, recipe, verdict, findings, scanId, willDo, note} or {ok:false, error}.",
  "link    Prints the shareable atomicagent://recipe/open link. Refuses a dangerous",
  "        recipe; a caution is printed on stderr.",
  "",
  "`-` reads the recipe from stdin. Web addresses are not fetched.",
  "Inspection only: no chat is created or sent, no code runs and no trust is granted.",
  "Agent tool processes may inspect stdin or a self-contained link; files require the operator's terminal.",
  "Input: at most 32 KiB of UTF-8; stdin must finish within 10 seconds.",
].join("\n");

export interface RecipeCommandDeps {
  write?: (text: string) => void;
  writeErr?: (text: string) => void;
  /** Defaults to reading the file with a size cap. */
  readFile?: (path: string) => string;
  /** Defaults to reading process.stdin with a size cap. */
  readStdin?: (signal: AbortSignal) => Promise<string>;
}

export async function recipeCommand(args: string[], deps: RecipeCommandDeps = {}): Promise<number> {
  const write = deps.write ?? ((t: string) => { process.stdout.write(t); });
  const writeErr = (text: string) => (deps.writeErr ?? ((t: string) => { process.stderr.write(t); }))(escapeRecipeTerminalText(text));
  // Escaping JSON code units preserves the exact decoded recipe while keeping
  // bidi, terminal controls and hidden instructions out of the terminal stream.
  const writeJson = (value: unknown) => write(`${JSON.stringify(value).replace(/[^\x20-\x7e]/g, char => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`)}\n`);
  const [sub, ...rest] = args;
  if (!sub || sub === "-h" || sub === "--help") {
    write(`${HELP}\n`);
    return 0;
  }
  if (sub !== "check" && sub !== "link") {
    writeErr(`unknown recipe command: ${sub}\n\n${HELP}\n`);
    return 2;
  }
  if (rest.includes("-h") || rest.includes("--help")) {
    write(`${HELP}\n`);
    return 0;
  }
  const json = sub === "check" && rest.includes("--json");
  const positional = sub === "check" ? rest.filter((a) => a !== "--json") : rest;
  const odd = positional.find((a) => a.startsWith("--"));
  if (odd !== undefined) {
    writeErr(`unknown option ${odd}\n\n${HELP}\n`);
    return 2;
  }
  if (positional.length !== 1) {
    writeErr(`recipe ${sub} takes one file (or - for stdin)\n\n${HELP}\n`);
    return 2;
  }
  const source = positional[0]!;
  if ((/^[a-z][a-z0-9+.-]*:/i.test(source) && !/^[a-z]:[\\/]/i.test(source) && !/^atomicagent:\/\//i.test(source)) || /^(?:\\\\|\/\/)/.test(source)) {
    writeErr("recipes are not downloaded: use a local file, stdin, or a self-contained atomicagent://recipe/open link. Network/device paths and other URI schemes are refused.\n");
    return 2;
  }
  const parsed = await load(source, sub === "check", deps);
  if (!parsed.ok) {
    if (json) writeJson({ ok: false, error: parsed.error });
    else writeErr(`${parsed.error}\n`);
    return 1;
  }
  const check = checkRecipe(parsed.recipe);
  if (sub === "check") {
    if (json) writeJson({ ok: true, recipe: parsed.recipe, ...check });
    else write(escapeRecipeTerminalText(formatCheck(parsed.recipe.title, check)));
    return check.verdict === "dangerous" ? 1 : 0;
  }
  if (check.verdict === "dangerous") {
    writeErr(`${formatCheck(parsed.recipe.title, check)}No link made: the check found this recipe dangerous.\n`);
    return 1;
  }
  const link = recipeToLink(parsed.recipe);
  if (!link.ok) {
    writeErr(`${link.error}\n`);
    return 1;
  }
  if (check.verdict === "caution") {
    writeErr(`caution: ${check.findings.map((f) => f.rule).filter((r, i, all) => all.indexOf(r) === i).join(", ")} (run \`recipe check\` for details)\n`);
  }
  write(`${link.link}\n`);
  return 0;
}

async function load(source: string, allowLink: boolean, deps: RecipeCommandDeps): Promise<RecipeParseResult> {
  if (/^atomicagent:\/\//i.test(source)) {
    if (!allowLink) return { ok: false, error: "recipe link takes a recipe file; this is already a link." };
    return parseRecipeLink(source);
  }
  // CLI startup #351 restores this marker from OS evidence even after env -i.
  // A standalone inspection command has no parent read-scope/input capability.
  // Supplied text is inert; a new arbitrary filesystem reader would bypass it.
  if (source !== "-" && Object.keys(process.env).some(key => key.toUpperCase() === AGENT_TOOL_CHILD_ENV)) {
    return { ok: false, error: "Recipe file inputs are operator-only. Use the person's terminal, or inspect already supplied text on stdin or a self-contained link." };
  }
  let text: string;
  try {
    text = source === "-"
      ? await readRecipeStdin(deps.readStdin)
      : (deps.readFile ?? readRecipeFile)(source);
  } catch (err) {
    return { ok: false, error: `cannot read ${source === "-" ? "stdin" : source}: ${err instanceof Error ? err.message : String(err)}` };
  }
  return parseRecipe(text);
}

function formatCheck(title: string, check: RecipeCheckResult): string {
  const lines = [`Recipe: ${title}`, `Verdict: ${check.verdict}`, check.note,
    "Inspection only: no chat is created or sent; no code runs and no permission or trust is granted.",
    "", "What opening it in a compatible client would do:"];
  for (const line of check.willDo) lines.push(`  - ${line}`);
  if (check.findings.length > 0) {
    lines.push("", "Findings:");
    for (const f of check.findings) lines.push(`  - ${f.severity} ${f.rule} (${f.file}, line ${f.line}): ${f.excerpt}`);
  }
  lines.push("", `Scan id: ${check.scanId}`);
  return `${lines.join("\n")}\n`;
}
