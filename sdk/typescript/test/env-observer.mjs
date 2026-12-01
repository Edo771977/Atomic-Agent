// Test-only observation before the actual sidecar entry; no values or authority
// are published, and neither argv nor bootstrap is replaced.
import { writeFileSync } from 'node:fs';
const present = name => Object.keys(process.env).some(key => key.toUpperCase() === name && process.env[key] !== undefined);
writeFileSync(process.env.W401_ENV_OBSERVATION_OUTPUT, JSON.stringify({
  ownerPresent: present('ATOMIC_AGENT_API_KEY'),
  launchPresent: present('ATOMIC_AGENT_TOKEN'),
  toolChildPresent: present('ATOMIC_AGENT_TOOL_CHILD'),
}), { mode: 0o600 });
