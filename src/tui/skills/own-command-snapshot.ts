import { readSelectedRule } from "./selected-path-rule.js";
import { assertVisibleCommandText } from "./command-review.js";
import { resolve, relative, isAbsolute, sep } from "node:path";
import { readAdmittedFile } from "../../tools/read-scope/read-admitted-file.js";
import { mentionTokens } from "../file-mentions/expand-mentions.js";
import { renderUserCommand, type UserCommand } from "../../plugins/user-commands.js";
import { REVIEWED_COMMAND_PREFIX } from "../../session/rendered-command-texts.js";

export async function snapshotOwnCommand(command: UserCommand | null, args: string, folder: string,
  admit: (path: string, source: boolean) => void, checkText: (text: string) => void, ruleKey?: string) {
  if (command) admit(command.file, true);
  else if (!ruleKey || !args.trim()) throw new Error("Provide an ordinary request for the selected rule.");
  const rendered = command ? await renderUserCommand(command, args) : {text:args, key:"ordinary request"};
  let remaining = 8192 - Buffer.byteLength(rendered.text);
  if (remaining <= 0) throw new Error("Command preview exceeds its byte limit.");
  assertVisibleCommandText(rendered.text);
  checkText(rendered.text);
  const files: Array<{ path: string; text: string }> = [];
  const paths = command ? [command.file] : [];
  const refs = mentionTokens(rendered.text);
  if (refs.length > 4) throw new Error("Command preview allows up to four file references.");
  for (const token of refs) {
    if (!/^[\p{L}\p{N}_-][\p{L}\p{M}\p{N}_./-]*$/u.test(token) || token.split("/").some(part => !part || part.startsWith("."))) {
      throw new Error("Command references require plain relative file paths.");
    }
    const path = resolve(folder, token);
    const rel = relative(folder, path);
    if (!rel || rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel)) throw new Error("Command reference outside the current folder.");
    admit(path, false);
    const bytes = await readAdmittedFile(path, Math.min(4096, remaining), undefined, true);
    remaining -= bytes.length;
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    assertVisibleCommandText(text);
    checkText(text);
    files.push({ path: token, text });
    paths.push(path);
  }
  const rule = ruleKey === undefined ? undefined : await readSelectedRule(folder, ruleKey, remaining, admit, checkText);
  const attached = rule && files.some(file => rule.matches(file.path));
  if (rule) paths.push(rule.file);
  const text = REVIEWED_COMMAND_PREFIX + JSON.stringify({ ...(command ? {source: command.source, command: command.name} : {source:"operator"}), content: rendered.text, files });
  checkText(text);
  return {
    text, rule, attached: !!attached, key: rendered.key,
    recheck() {
      for (const [i, path] of paths.entries()) admit(path, command !== null && i === 0);
      checkText(text);
      if (rule) checkText(JSON.stringify(rule.data));
    },
  };
}
