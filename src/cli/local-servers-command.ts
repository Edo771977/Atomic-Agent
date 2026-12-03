import { getUserConfigPath, readUserConfigFileSync } from "../config/config-file.js";
import { resolveStateDir } from "../config/load-config.js";
import { resolveProjectConstraint } from "../config/project-constraint-match.js";
import { offlineRefusal } from "../llm/offline-network.js";
import { currentProviderPolicy, intersectProviderPolicies } from "../llm/provider-policy.js";
import { activePolicy } from "../policy/policy-active.js";
import { createPolicyEvaluation } from "../policy/policy-enforce.js";
import { isVerifiedOperatorProcess } from "../sandbox/usage-operator-context.js";
import {
  describeDetectedServer,
  detectLocalServers,
  type DetectedLocalServer,
} from "../llm/provider/presets/detect-local-servers.js";

export const LOCAL_SERVERS_HELP =
  [
    "atomic-agent local-servers: inspect fixed loopback model-list endpoints",
    "",
    "Usage:",
    "  atag local-servers [--json]",
    "",
    "Checks Ollama (127.0.0.1:11434), LM Studio (127.0.0.1:1234) and the Llama app",
    "or a llama-server on its default port (127.0.0.1:9931). Displays only what",
    "each endpoint reports. This does not save, activate or trust a provider.",
    "",
    "  --json   Print { servers: [{ kind, label, baseUrl, models }] }",
  ].join("\n") + "\n";

export interface LocalServersDeps {
  readonly detect?: typeof detectLocalServers;
  readonly verifyOperator?: () => boolean;
  readonly signal?: AbortSignal;
  readonly admit?: Parameters<typeof detectLocalServers>[0]["admit"];
  readonly write?: (text: string) => void;
  readonly writeErr?: (text: string) => void;
}

/** What the plain listing prints: one block per server, or one line for none. */
export function formatLocalServers(servers: readonly DetectedLocalServer[]): string {
  if (servers.length === 0) {
    return "No admitted loopback endpoint returned a usable model list.\n";
  }
  const lines: string[] = ["Unverified loopback endpoint reports"];
  for (const server of servers) {
    lines.push(`${describeDetectedServer(server)} at ${server.baseUrl}`);
    for (const model of server.models) {
      lines.push(`  ${model}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

export async function localServersCommand(
  args: readonly string[],
  deps: LocalServersDeps = {},
): Promise<number> {
  const write = deps.write ?? ((t: string) => { process.stdout.write(t); });
  const writeErr = deps.writeErr ?? ((t: string) => { process.stderr.write(t); });
  if (args.includes("-h") || args.includes("--help")) {
    write(LOCAL_SERVERS_HELP);
    return 0;
  }
  const json = args.includes("--json");
  const unknown = args.find((a) => a !== "--json");
  if (unknown !== undefined) {
    writeErr(`Unsupported local-servers option.\n\n${LOCAL_SERVERS_HELP}`);
    return 2;
  }
  if (!(deps.verifyOperator ?? isVerifiedOperatorProcess)()) {
    writeErr("Local model server discovery requires a verified operator process.\n");
    return 77;
  }
  try {
    deps.signal?.throwIfAborted();
    const admit = deps.admit ?? localServerAdmission();
    const servers = await (deps.detect ?? detectLocalServers)({
      admit, ...(deps.signal === undefined ? {} : { signal: deps.signal }),
    });
    write(json ? `${JSON.stringify({ servers })}\n` : formatLocalServers(servers));
    return 0;
  } catch {
    writeErr(deps.signal?.aborted === true ? "Local server discovery cancelled.\n" : "Cannot verify policy for local server discovery.\n");
    return 1;
  }
}

function localServerAdmission(): Parameters<typeof detectLocalServers>[0]["admit"] {
  const cwd = process.cwd();
  const config = readUserConfigFileSync(getUserConfigPath(resolveStateDir()));
  const folder = config === null ? undefined : resolveProjectConstraint(config, cwd);
  const inherited = currentProviderPolicy();
  const project = inherited && folder ? intersectProviderPolicies(inherited, folder) : (inherited ?? folder);
  const organization = activePolicy();
  if (organization.sources.some(source => source.state === "unreachable" || source.state === "invalid")) {
    throw new Error("Configured organization policy unavailable");
  }
  const org = createPolicyEvaluation(organization, cwd);
  return (providerId, url) => offlineRefusal(url, "local model server discovery") === null
    && (project === undefined || (project.allows(providerId) && project.allowsEgress("web")))
    && org.refusal("os.web.fetch", { url }) === null
    && !org.asks("os.web.fetch", { url });
}
