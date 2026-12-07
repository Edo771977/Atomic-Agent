import { createHash } from "node:crypto";
import { basename, join } from "node:path";
import { readAdmittedFile } from "../../tools/read-scope/read-admitted-file.js";
import { compileGlob } from "../../tools/os/fs/fs-glob-pattern.js";
import { ruleBody, rulePathPatterns } from "../../runtime/project-path-rules.js";
import { assertVisibleCommandText } from "./command-review.js";

export async function readSelectedRule(folder: string, key: string, limit: number,
  admit: (path: string, source: boolean) => void, checkText: (text: string) => void) {
  if (!/^(?:\.atomic-agent\/rules\/[\w-]+\.md|\.cursor\/rules\/[\w-]+\.mdc)$/.test(key) || key.length > 150) {
    throw new Error("Choose one .atomic-agent/rules/NAME.md or .cursor/rules/NAME.mdc file.");
  }
  const file = join(folder, key);
  admit(file, false);
  const bytes = await readAdmittedFile(file, Math.min(2048, limit), undefined, true);
  const source = new TextDecoder("utf-8", {fatal:true,ignoreBOM:true}).decode(bytes);
  assertVisibleCommandText(source);
  checkText(source);
  const patterns = rulePathPatterns(source);
  if (!patterns.length || patterns.length > 8 || patterns.some(pattern =>
    pattern.length > 96 || !/^[\p{L}\p{M}\p{N}_.*?/-]+$/u.test(pattern) ||
    pattern.split("/").some(part => !part || part === "." || part === "..") ||
    (pattern.match(/\*/g)?.length ?? 0) > 3)) {
    throw new Error("Choose a rule with up to eight simple workspace-relative path globs.");
  }
  const matchers = patterns.map(pattern => ({glob:compileGlob(pattern), anywhere:!pattern.includes("/")}));
  const body = ruleBody(source);
  if (!body) throw new Error("The selected rule has no text.");
  return {
    admitObservation: (path: string) => admit(path, false),
    file, revision: createHash("sha256").update(bytes).digest("hex"),
    data: Object.freeze({source: key, patterns: Object.freeze(patterns), body}),
    matches(path: string) { return matchers.some(({glob,anywhere}) => glob.test(anywhere ? basename(path) : path)); },
  };
}
