/** Human-only project export. Store metadata and replay inputs never enter the writer. */
import { lstat, open, realpath } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep, win32 } from "node:path";
import { pathToFileURL } from "node:url";
import { canonicalTurnWritePath } from "../approval/turn-write-grants.js";
import type { ScenarioContract } from "../tools/browser/scenario-contract.js";
import { scenarioDigest, serializeScenario } from "../tools/browser/scenario-store.js";
import { requireFsApproval } from "../tools/os/fs/fs-require-approval.js";
import { deceptiveMediaName } from "../tools/os/media-text/media-text-admission.js";
import { readAdmittedFile } from "../tools/read-scope/read-admitted-file.js";
import type { ToolContext } from "../tools/tool-registry.js";
import type { ScenarioConsumerDependencies, ScenarioPresentation } from "./scenario-consumer.js";

class ExportError extends Error {}
function refuse(message: string): never { throw new ExportError(message); }
const exists = "The destination already exists. Choose a new filename.";
const key = (s: string) => process.platform === "win32" || process.platform === "darwin" ? s.toLowerCase() : s;
const inside = (root: string, path: string) => {
  const part = relative(root, path);
  return !isAbsolute(part) && part !== ".." && !part.startsWith(".." + sep);
};
const stat = (path: string) => lstat(path, { bigint: true });
type Info = Awaited<ReturnType<typeof stat>>;
const sameId = (a: Info, b: Info) => a.ino !== 0n && a.dev === b.dev && a.ino === b.ino;

function components(path: string) {
  if (isAbsolute(path) || win32.isAbsolute(path)) refuse("Use a project-relative path.");
  if (!path.endsWith(".json")) refuse("Choose a .json filename.");
  if (deceptiveMediaName(path) || /[\u00ad\u034f\u180e\u2061-\u206f\u2028\u2029]/u.test(path) ||
      Buffer.from(path).toString() !== path) refuse("Remove control or invisible characters.");
  const parts = process.platform === "win32" ? path.split(/[\\/]/) : path.split(sep);
  for (const part of parts) {
    if (part === "." || part === "..") continue;
    if (/[<>:"|?*\\]|[. ]$/u.test(part) || /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[1-9¹²³]) *(?:\.|$)/i.test(part) ||
      (process.platform === "win32" && /^(?=[^.]{1,8}(?:\.|$))[^ .]+~\d+(?:\.[^ .]{1,3})?$/u.test(part))) refuse("Choose an ordinary name without Windows aliases or reserved characters.");
  }
  return parts;
}

export async function exportScenario(entry: { scenario: Readonly<ScenarioContract>; hash: string }, path: string,
  ctx: ToolContext, deps: ScenarioConsumerDependencies, ui: ScenarioPresentation, active: () => void) {
  let created = false;
  try {
    const parts = components(path);
    const file = parts.pop()!;
    const root = resolve(ctx.workingDir);
    const project = await realpath(root);
    const state = deps.stateDir(ctx);
    const inspect = async () => {
      active();
      if (await realpath(root) !== project) refuse("Project changed.");
      let named = root, parent = project;
      for (const part of parts) {
        named = resolve(named, part);
        if (!inside(root, named)) refuse("The path leaves the project.");
        parent = await realpath(named);
        if (!inside(project, parent)) refuse("A link leaves the project.");
      }
      const info = await stat(parent);
      if (!info.isDirectory() || !info.ino) refuse("Choose an existing parent directory.");
      const target = join(parent, file);
      for (const input of [deps.stateDir(ctx), ...deps.protectedInputs(), ...(deps.approval.trustConfigPaths ?? []),
        ...(deps.approval.declaredInputs?.inputsOf(ctx.sessionId) ?? [])]) {
        for (const protectedPath of [resolve(input), canonicalTurnWritePath(resolve(input))]) {
          if ([join(named, file), target].some(candidate => inside(key(protectedPath), key(candidate))))
            refuse("Choose a destination outside protected inputs and agent state.");
        }
      }
      active();
      return { target, info };
    };
    const accepted = await inspect();
    const { target } = accepted;
    const verify = async () => {
      const current = await inspect();
      if (current.target !== target || !sameId(accepted.info, current.info)) refuse("Destination changed.");
    };
    try { await stat(target); refuse(exists); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }

    const { scenario, hash } = entry;
    const data = serializeScenario(scenario);
    const privatePaths = [state, canonicalTurnWritePath(state)].flatMap(dir =>
      [dir, dir.split(sep).join("/"), pathToFileURL(dir).href]);
    const sensitive = (value: unknown): boolean => {
      if (typeof value === "string") return deps.maskOutput(value) !== value ||
        privatePaths.some(dir => key(value).includes(key(dir)));
      return !!value && typeof value === "object" && Object.values(value).some(sensitive);
    };
    if (scenarioDigest(scenario) !== hash || sensitive(scenario)) refuse("Review private data or changed content before exporting.");
    const warnings = scenario.steps.flatMap((step, index) => step.kind === "type" && step.text !== undefined
      ? [String(index + 1) + ". This step contains plain text that will be written to the file."] : []);
    const preview = [scenario.name + " · " + hash, path, target, ...warnings, data].join("\n");
    if (deps.maskOutput(preview) !== preview || deceptiveMediaName(target)) refuse("Review the private or ambiguous preview.");
    active();
    ui.present(preview);
    await requireFsApproval(deps.approval, { kind: "write", paths: [target], targetPaths: [target],
      sessionId: ctx.sessionId, tool: "scenario.export", reason: "Export scenario definition",
      preview, workingDir: root, trustConfigPaths: deps.approval.trustConfigPaths }, ctx.signal);
    await verify();
    active();
    const handle = await open(target, "wx", 0o600);
    created = true;
    const check = async (id: Info) => {
      await verify();
      const named = await stat(target);
      if (!named.isFile() || named.nlink !== 1n || !sameId(id, named)) refuse("File identity changed.");
      active();
    };
    let id: Info;
    try {
      id = await handle.stat({ bigint: true });
      await check(id);
      await handle.writeFile(data, "utf8");
    } finally { await handle.close(); }
    await check(id);
    const bytes = Buffer.from(data);
    if (!(await readAdmittedFile(target, bytes.length, ctx.signal, true, id)).equals(bytes)) refuse("File content changed.");
    await check(id);
    return { ok: true, text: deps.maskOutput("Exported " + path + " · " + hash) };
  } catch (error) {
    const reason = created ? "Could not verify the new file. Inspect it before retrying." :
      error instanceof ExportError ? error.message :
      (error as NodeJS.ErrnoException)?.code === "EEXIST" ? exists :
      "Export stopped. Check the existing project folder and write permission.";
    return { ok: false, text: reason + " Ask the human to review and retry." };
  }
}
