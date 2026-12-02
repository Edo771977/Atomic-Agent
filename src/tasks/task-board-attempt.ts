import { AsyncLocalStorage } from "node:async_hooks";

declare const boardAttemptBrand: unique symbol;

/** Capability issued only from a successfully stored task claim. */
export interface TaskBoardAttempt {
  readonly [boardAttemptBrand]: true;
}

type Proof = {
  sessionId: string;
  birthId: string;
  signal: AbortSignal;
  attest: () => boolean;
  onEnter?: () => void;
  spent: boolean;
};

const issued = new WeakMap<TaskBoardAttempt, Proof>();
const active = new AsyncLocalStorage<{ attempt: TaskBoardAttempt; proof: Proof; live: boolean } | undefined>();

export function issueTaskBoardAttempt(proof: Omit<Proof, "spent">): TaskBoardAttempt {
  const attempt = Object.freeze({}) as TaskBoardAttempt;
  issued.set(attempt, { ...proof, spent: false });
  return attempt;
}

/** Activate only inside runtime's actual FIFO-held task turn. */
export async function withTaskBoardAttempt<T>(
  attempt: TaskBoardAttempt | undefined,
  sessionId: string,
  birthId: string,
  run: () => Promise<T>,
): Promise<T> {
  const proof = attempt === undefined ? undefined : issued.get(attempt);
  if (!attempt || !proof || proof.spent || proof.signal.aborted ||
      proof.sessionId !== sessionId || proof.birthId !== birthId || !proof.attest()) {
    return active.run(undefined, run);
  }
  proof.spent = true;
  proof.onEnter?.();
  const frame = { attempt, proof, live: true };
  try { return await active.run(frame, run); }
  finally { frame.live = false; }
}

/** A nested turn receives its own frame, and retained continuations lose access. */
export function currentTaskBoardAttempt(sessionId: string, birthId: string | undefined): TaskBoardAttempt | undefined {
  const frame = active.getStore();
  if (!frame?.live || frame.proof.signal.aborted || frame.proof.sessionId !== sessionId ||
      frame.proof.birthId !== birthId) return undefined;
  return frame.attempt;
}
