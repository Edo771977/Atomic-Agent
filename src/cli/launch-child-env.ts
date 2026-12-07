import { launchPathEnvironment } from "./launch-path.js";
import { getConfig } from "../config/index.js";
import { buildApiKeyCommandEnv } from "../llm/provider/openai/api-key-command-env.js";
import { apiKeyCommandCredentials } from "../llm/provider/openai/api-key-command-credentials.js";
import { isSecretEnvName } from "../sandbox/command-env.js";
import { isCliTelemetryOptOut, isCredentialAliasValue } from "../llm/provider/openai/api-key-command-credentials.js";

/** Launch keeps non-secret client settings; provider CLI's operating allowlist is separate. */
export function launchChildEnv(base: NodeJS.ProcessEnv, ownerKey?: string): NodeJS.ProcessEnv {
  const env = buildApiKeyCommandEnv(base, apiKeyCommandCredentials(getConfig()));
  const secretName = (name: string): boolean => isSecretEnvName(name) || /^(AWS_ACCESS_KEY_ID|GOOGLE_APPLICATION_CREDENTIALS|CLOUDSDK_AUTH_ACCESS_TOKEN_FILE)$/i.test(name);
  const values = new Set(Object.entries(base).filter(([name]) => secretName(name)).map(([, value]) => value).filter(isCredentialAliasValue));
  if (isCredentialAliasValue(ownerKey)) values.add(ownerKey);
  for (const [name, value] of Object.entries(env)) {
    if (!isCliTelemetryOptOut(name) && (secretName(name) || value !== undefined && values.has(value))) delete env[name];
  }
  return launchPathEnvironment(env);
}
