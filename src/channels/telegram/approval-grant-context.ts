export { captureChannelGrantContext as captureTelegramGrantContext, type ChannelGrantContextDeps as TelegramGrantContextDeps } from "../approval-grant-context.js";

/** Each pairing change creates a fresh binding, even when a previous numeric id returns. */
export interface TelegramApprovalOwner { readonly userId: number | null }

export function sameTelegramApprovalOwner(bound: TelegramApprovalOwner, live: TelegramApprovalOwner): boolean {
  return bound === live && bound.userId !== null && Number.isSafeInteger(bound.userId) && bound.userId > 0;
}

export function bindTelegramApprovalRoute(
  owner: TelegramApprovalOwner,
  liveOwner: () => TelegramApprovalOwner,
  bridgeIsCurrent: () => boolean,
): () => boolean {
  return () => sameTelegramApprovalOwner(owner, liveOwner()) && bridgeIsCurrent();
}
