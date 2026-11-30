import { AGENT_TOOL_CHILD_ENV } from "../sandbox/command-env.js";
import { findToolRunner, type ToolRunnerRecord } from "../sandbox/tool-runner-registry.js";
import { isSensitiveCliOperation, requestToolConsent } from "../http/tool-consent-channel.js";

/** An unavailable/declined one-shot never executes the requested operation. */
export const CLI_TOOL_CONSENT_REFUSED = 77;
let consentedOperation: string | undefined;
export function hasCliToolConsent(operation: string): boolean { return consentedOperation === operation; }

/** Called before configuration, command dispatch, help aliases or TUI startup. */
export async function enforceCliToolBoundary(argv: readonly string[], options: { registryDirs?: readonly string[] } = {}): Promise<number | undefined> {
  let record: ToolRunnerRecord | undefined;
  try { record = findToolRunner(options); }
  catch {
    process.stderr.write("Cannot verify the CLI tool-child boundary; command refused.\n");
    return CLI_TOOL_CONSENT_REFUSED;
  }
  const marked = Object.keys(process.env).some(name => name.toUpperCase() === AGENT_TOOL_CHILD_ENV);
  if (!record && !marked) return undefined;
  // Existing domain-specific hard refusals continue to see the compatibility
  // marker even after env -i, unset, or a caller's false/empty replacement.
  process.env[AGENT_TOOL_CHILD_ENV] = "1";
  if (record) {
    process.env.ATOMIC_AGENT_STATE_DIR = record.stateDir;
    for (const name of ["ATOMIC_AGENT_POLICY_STATE_DIR", "ATOMIC_AGENT_POLICY_SYSTEM_PATH", "ATOMIC_AGENT_POLICY_FILE_PINS"]) {
      if (typeof record.policyEnv?.[name] === "string") process.env[name] = record.policyEnv[name];
      else delete process.env[name];
    }
  }
  if (!isSensitiveCliOperation(argv)) return undefined;
  if (!record || !await requestToolConsent(record, argv)) {
    process.stderr.write("Agent tool CLI consent unavailable or declined. No operation was performed; use the operator's terminal or an agent with an active approval host (exit 77).\n");
    return CLI_TOOL_CONSENT_REFUSED;
  }
  consentedOperation = argv[0];
  return undefined;
}
