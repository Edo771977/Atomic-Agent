import { forkOwnerDm } from "../channel-fork.js";
import type { InboundContext, TelegramTarget } from "./inbound-handler.js";

interface ForkRef { key: string; label: string; target: TelegramTarget; isPrivate: boolean }

export function runTelegramFork(ref: ForkRef, ctx: InboundContext, owner: number, at?: string): string | null {
  if (ctx.runtime.offlineMode?.isEnabled() !== false) return null;
  if (!ref.isPrivate || ref.target.chatId !== owner) return "Fork is available only in the owner's direct message.";
  const { current: sourceId, dmBirthId } = ctx.sessionPointer.get(ref.key);
  if (!dmBirthId) return "This conversation cannot be forked.";
  const copy = forkOwnerDm(ctx.runtime, sourceId, { birthId: dmBirthId, id: owner,
    ...(ref.target.threadId === undefined ? {} : { threadId: ref.target.threadId }) }, at);
  if (!copy) return "This conversation cannot be forked.";
  ctx.sessionPointer.setCurrent(ref.key, copy.id, ref.label, copy.birthId);
  if (sourceId) ctx.releaseApprovalSession?.(sourceId);
  return "This direct message now continues a copy of the conversation.";
}
