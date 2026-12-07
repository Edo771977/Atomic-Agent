import type { RunTurnOptions } from "../../agent/agent-contract.js";
import type { ApprovalGate } from "../../approval/approval-gate.js";
import { getStateSecretDirectories, getStateSecretPaths, type AtomicAgentConfig } from "../../config/index.js";
import { maskSecrets } from "../../error-reporting/secret-detector.js";
import { isOfflineNetwork } from "../../llm/offline-network.js";
import { createScopedMentions } from "../../mentions/scoped-mentions.js";
import { isFusionWorkerSessionId, readFusionWorkerMeta } from "../../session/fusion-worker-session.js";
import { sessionBirthId, type SessionState } from "../../session/session-state.js";
import { userNamedPaths } from "../../tools/read-scope/read-scope-roots.js";
import type { ToolContext, ToolRegistry } from "../../tools/tool-registry.js";
import { runtimeKnownSecrets } from "../runtime-known-secrets.js";

/** Called by AgentLoop after its taint reset, inside the runtime's owned turn/policy. */
export function createRuntimeMentionInput(deps: {
  registry: Pick<ToolRegistry, "invoke" | "observeDispatch" | "dispatchRefusal">;
  approvals: Pick<ApprovalGate, "ruleDecisionFor" | "noteUntrustedContent">;
  readConfig(): AtomicAgentConfig;
}) {
  return async (session: SessionState, options: Pick<RunTurnOptions, "userMessage" | "signal" | "toolFilter">): Promise<string> => {
    const text = options.userMessage ?? "";
    // A worker brief is model output, not a human request to inline files or fetch URLs.
    if (isFusionWorkerSessionId(session.id) || readFusionWorkerMeta(session.metadata) !== null || options.signal.aborted) return text;
    const context: ToolContext = { workingDir: session.workingDir, sessionId: session.id,
      sessionBirthId: sessionBirthId(session), stepIndex: 0, signal: options.signal,
      readRoots: userNamedPaths(session.turns), ...(options.toolFilter ? { toolFilter: options.toolFilter } : {}) };
    const source = createScopedMentions({
      roots: () => [session.workingDir, ...userNamedPaths(session.turns)],
      protectedFiles: () => getStateSecretPaths(deps.readConfig().paths),
      protectedFolders: () => getStateSecretDirectories(deps.readConfig().paths.stateDir),
      mask: value => maskSecrets(value, runtimeKnownSecrets(deps.readConfig())),
      offline: isOfflineNetwork,
      onRead(path) {
        if (options.toolFilter && !options.toolFilter("os.fs.read")) throw Error("mention unavailable");
        // Observation tightens provider policy before the data enters any prompt.
        deps.registry.observeDispatch("os.fs.read", { path }, context);
        if (deps.registry.dispatchRefusal("os.fs.read", { path }, context)) throw Error("mention unavailable");
        const rule = deps.approvals.ruleDecisionFor({ sessionId: session.id, tool: "os.fs.read",
          category: "fs_read_outside", targetPaths: [path], workdir: session.workingDir });
        if (rule === "deny" || rule === "ask") throw Error("mention unavailable");
      },
      onUntrusted: () => deps.approvals.noteUntrustedContent(session.id, "a user-mentioned source"),
      dispatch(tool, args, signal) {
        if (options.toolFilter && !options.toolFilter(tool)) throw Error("mention unavailable");
        return deps.registry.invoke(tool, args, { ...context, signal });
      },
    });
    return source.expand(text, session.workingDir, options.signal);
  };
}

/** Palette only: bounded filesystem walk, same fresh inventory, no Git subprocess fallback. */
export function runtimeMentionPalette(workingDir: string, readConfig: () => AtomicAgentConfig): string[] {
  return createScopedMentions({
    roots: () => [workingDir],
    protectedFiles: () => getStateSecretPaths(readConfig().paths),
    protectedFolders: () => getStateSecretDirectories(readConfig().paths.stateDir),
    mask: text => maskSecrets(text, runtimeKnownSecrets(readConfig())),
    onRead() {}, onUntrusted() {}, offline: isOfflineNetwork,
  }).inventory(workingDir, new AbortController().signal);
}
