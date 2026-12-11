/** Shared runtime/sidecar app admission; enabling the catalog grants no read scope. */
import { join } from "node:path";
import { getConfig, getStateSecretPaths, getStateSecretDirectories, getTrustConfigPaths, type AtomicAgentConfig } from "../config/index.js";
import { requireApproval, type DangerousToolOptions } from "../approval/dangerous-tool.js";
import { isInside } from "../approval/fanout-scope.js";
import { createAppReader } from "../tools/app/app-reader.js";
import { createAppWriter } from "../tools/app/app-writer.js";
import { type AppToolsDependencies } from "../tools/app/app-tools.js";
import { createReadTargetCheck } from "../tools/read-scope/confine-reads.js";
import { findChromeExecutable } from "../tools/browser/find-chrome-executable.js";
import { runtimeKnownSecrets } from "./runtime-known-secrets.js";
import { maskSecrets } from "../error-reporting/secret-detector.js";
export function runtimeAppAccess(config: AtomicAgentConfig, approval: DangerousToolOptions): AppToolsDependencies {
  const maskOutput = (text: string) => maskSecrets(text, runtimeKnownSecrets(getConfig()));
  const root = join(config.paths.stateDir, "apps");
  const common = { stateDir: () => config.paths.stateDir, memoryEnabled: () => getConfig().memory.notes.enabled,
    readRoots: (ctx: import("../tools/tool-registry.js").ToolContext) => [ctx.workingDir, ...ctx.readRoots ?? []], protectedInputs: () => [...getStateSecretPaths(getConfig().paths), ...getStateSecretDirectories(config.paths.stateDir)],
    checkRead: createReadTargetCheck({ grantedDirs: id => approval.approvals.fanoutScopes.scopeFor(id), readScope: () => getConfig().agent.readScope, approvals: approval }) };
  return { enabled: () => config.tools.apps?.enabled === true && getConfig().tools.apps?.enabled === true,
    reader: createAppReader({ ...common, maskOutput }), writer: createAppWriter({ ...common, approval: { ...approval, trustConfigPaths: getTrustConfigPaths(config.paths) } }), approval, maskOutput, memoryEnabled: () => getConfig().memory.notes.enabled,
    executablePath: () => findChromeExecutable({ channel: config.browser.channel, executablePath: config.browser.executablePath })?.path ?? null,
    admit: async ctx => {
      if (![ctx.workingDir, ...ctx.readRoots ?? []].some(path => isInside(path, root))) await requireApproval(approval, { sessionId: ctx.sessionId, tool: "app.store", category: "fs_read_outside", workdir: ctx.workingDir,
        reason: "Read only the local app store for this operation", preview: root, affectedResources: [root] }, ctx.signal, true);
      return { ...ctx, readRoots: [...ctx.readRoots ?? [], root] };
    },
  };
}
