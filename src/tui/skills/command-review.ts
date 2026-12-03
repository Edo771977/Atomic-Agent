import { randomBytes } from "node:crypto";

interface ReviewScope { session: string; birth: string; folder: string }

/** One pending editor decision per TUI, never persisted or shared with the runtime. */
export class CommandReview {
  private pending?: { scope: ReviewScope; text: string; code: string; until: number };

  clear(): void { delete this.pending; }

  stage(scope: ReviewScope, text: string): { text: string; code: string } {
    this.clear();
    if (!scope.session || !scope.birth || !scope.folder || !text.trim()
      || Buffer.byteLength(text) > 8192
      || /[^\x20-\x7e\n]/u.test(text)) throw new Error("Command preview requires printable ASCII text within 8192 bytes.");
    const code = randomBytes(16).toString("hex");
    this.pending = { text, code, scope: { ...scope }, until: Date.now() + 120_000 };
    return { text, code };
  }

  consume(scope: ReviewScope, code: string): string {
    const pending = this.pending;
    this.clear();
    if (!pending || pending.code !== code || pending.until <= Date.now() || scope.session !== pending.scope.session
      || scope.birth !== pending.scope.birth || scope.folder !== pending.scope.folder) {
      throw new Error("Command confirmation expired or the current chat changed. Preview the command again.");
    }
    return pending.text;
  }
}
