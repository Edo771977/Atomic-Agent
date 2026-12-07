import type { ReviewedPathRule } from "../../session/reviewed-path-rule.js";
import { randomBytes } from "node:crypto";

export interface ReviewScope { session: string; birth: string; folder: string }
export interface ReviewedTurn extends ReviewScope { recheck?: () => void; rule?: ReviewedPathRule }

/** Reject terminal control, invisible formatting and malformed UTF-16 without normalising visible text. */
export function assertVisibleCommandText(text: string): void {
  if (/[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\u2028\u2029\uFFF9-\uFFFB]/u.test(text.replace(/\r\n|\n/g, ""))) {
    throw new Error("Command preview contains an invisible or ambiguous control character.");
  }
}

/** One pending editor decision per TUI, never persisted or shared with the runtime. */
export class CommandReview {
  private pending?: { scope: ReviewScope; text: string; code: string; until: number; recheck?: () => void; rule?: ReviewedPathRule };

  clear(): void { delete this.pending; }

  stage(scope: ReviewScope, text: string, recheck?: () => void, rule?: ReviewedPathRule): { text: string; code: string } {
    this.clear();
    if (!scope.session || !scope.birth || !scope.folder || !text.trim() || Buffer.byteLength(text) > 8192) {
      throw new Error("Command preview needs visible text within 8192 UTF-8 bytes.");
    }
    assertVisibleCommandText(text);
    const code = randomBytes(16).toString("hex");
    this.pending = { text, code, ...(rule && {rule}), scope: { ...scope }, ...(recheck && { recheck }), until: Date.now() + 120_000 };
    return { text, code };
  }

  consume(scope: ReviewScope, code: string, send?: (text: string, turn: ReviewedTurn) => void): string {
    const pending = this.pending;
    this.clear();
    if (!pending || pending.code !== code || pending.until <= Date.now() || scope.session !== pending.scope.session
      || scope.birth !== pending.scope.birth || scope.folder !== pending.scope.folder) {
      throw new Error("Command confirmation expired or the current chat changed. Preview the command again.");
    }
    pending.recheck?.();
    send?.(pending.text, { ...scope, ...(pending.rule && {rule:pending.rule}), ...(pending.recheck && { recheck: pending.recheck }) });
    return pending.text;
  }
}
