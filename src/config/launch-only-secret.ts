/** The serve owner credential is resolved only from explicit launch inputs. */
export function isLaunchOnlySecretName(name: string): boolean {
  return name.toUpperCase() === "ATOMIC_AGENT_API_KEY";
}

/** Mirror saved credentials for live resolution, without restoring serve's owner key. */
export function setLiveSecretEnv(name: string, value: string | null, env: NodeJS.ProcessEnv = process.env): void {
  if (isLaunchOnlySecretName(name)) return;
  if (value === null) delete env[name];
  else env[name] = value;
}
