import { readFileSync, readlinkSync, statSync } from "node:fs";
import { createPersonaConsentAuthority, type PersonaConsentOptions } from "../approval/persona-consent.js";
import { isVerifiedOperatorProcess } from "../sandbox/usage-operator-context.js";

/** Linux stat fields 4â€“7, after the final ')' delimiting comm. */
function processGroup(pid: number) {
  const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
  const [parent, group, session, terminal] = stat.slice(stat.lastIndexOf(")") + 2).split(" ").slice(1, 5).map(Number);
  if (!parent || !group || !session || !terminal) throw Error("Missing terminal identity");
  return { parent, group, session, terminal };
}

function captureConsole() {
  if (process.platform !== "linux" || !process.stdin.isTTY || !process.stdout.isTTY) return;
  const tty = readlinkSync("/proc/self/fd/0");
  if (!/^\/dev\/tty[1-9]\d*$/.test(tty) || readlinkSync("/proc/self/fd/1") !== tty) return;
  const original = processGroup(process.pid);
  if (!hasConsoleLogin(original, pid => {
    const proc = `/proc/${pid}`;
    return { ...processGroup(pid), image: readlinkSync(`${proc}/exe`), uid: statSync(proc).uid };
  }) || !isVerifiedOperatorProcess()) return;
  return () => {
    const current = processGroup(process.pid);
    return current.parent === original.parent && current.group === original.group &&
      current.session === original.session && current.terminal === original.terminal &&
      readlinkSync("/proc/self/fd/0") === tty && readlinkSync("/proc/self/fd/1") === tty;
  };
}

type ConsoleProcess = ReturnType<typeof processGroup>;

export function hasConsoleLogin(original: ConsoleProcess, read: (pid: number) => ConsoleProcess & { image: string; uid: number }): boolean {
  let pid = original.parent;
  for (let depth = 0; depth < 16 && pid > 1; depth++) {
    const ancestor = read(pid);
    if (ancestor.terminal !== original.terminal || ancestor.session !== original.session) return false;
    if (/^\/(?:usr\/)?bin\/login$/.test(ancestor.image)) return ancestor.uid === 0 && ancestor.parent === 1;
    if (!/^\/(?:usr\/)?bin\/(?:ba|da|z|k)?sh$/.test(ancestor.image)) return false;
    pid = ancestor.parent;
  }
  return false;
}

/** Only the local TUI owns this closure. Unverifiable launches remain unavailable. */
export function composeTuiPersonaConsent(present?: PersonaConsentOptions["present"]) {
  let recheck: (() => boolean) | undefined;
  try { if (present) recheck = captureConsole(); } catch { /* OS evidence unavailable */ }
  return createPersonaConsentAuthority({ present, isOperator: () => recheck?.() === true });
}
