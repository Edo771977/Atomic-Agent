import { Socket } from "node:net";

/** Host-created liveness pipe; never a model argument or environment grant. */
export function watchToolRunnerOwner(): () => void {
  if (process.platform !== "linux") throw new Error("Owner-supervised tool runner unavailable.");
  const owner = new Socket({ fd: 3, readable: true, writable: false });
  const died = (): void => {
    // The runner owns this private session/group. Bubblewrap additionally ties
    // its PID namespace to this runner with --die-with-parent.
    try { process.kill(-process.pid, "SIGKILL"); }
    finally { process.exit(77); }
  };
  owner.once("end", died); owner.once("error", died); owner.resume();
  return () => { owner.removeListener("end", died); owner.removeListener("error", died); owner.destroy(); };
}
