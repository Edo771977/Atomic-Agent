/**
 * Variables that point a client at a local socket. Dropped from the
 * environment of a command run without network, so a client fails
 * plainly instead of looking for its socket.
 */
export const LOCAL_SOCKET_ENV_VARS: readonly string[] = [
  "SSH_AUTH_SOCK",
  "SSH_AGENT_PID",
  "DOCKER_HOST",
  "CONTAINER_HOST",
  "DBUS_SESSION_BUS_ADDRESS",
  "DBUS_SYSTEM_BUS_ADDRESS",
  "GPG_AGENT_INFO",
];

/** A copy of `env` without the local-socket variables. */
export function withoutLocalSocketEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = { ...env };
  for (const name of LOCAL_SOCKET_ENV_VARS) delete out[name];
  return out;
}
