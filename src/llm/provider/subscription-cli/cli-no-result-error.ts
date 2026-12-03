import type { SubscriptionCliName } from "../../../config/llm-config.js";
import {
  cliOutdatedMark,
  cliUpdateCommands,
  noteOutdatedCli,
  outdatedCliMessage,
  type CliVersionVerdict,
} from "./cli-version-check.js";
import { SubscriptionCliInvocationError } from "./subscription-cli-errors.js";

/** A successful stream exit without its final result. Evidence is limited to the configured adapter. */
export function noResultEnvelopeError(
  cli: SubscriptionCliName,
  verdict: CliVersionVerdict | null = null,
  platform: NodeJS.Platform = process.platform,
): SubscriptionCliInvocationError {
  const product = cli === "claude" ? "Claude Code" : "Codex";
  const update = cliUpdateCommands(cli, platform).map(command => `\`${command}\``).join(" or ");
  const error = new SubscriptionCliInvocationError(
    `${product} finished without sending a final result. Send the message again. If it keeps happening, update it with ${update} and restart Atomic Agent.`,
    0,
    "no_result_envelope",
  );
  // This new diagnostic takes only the adapter-identified version evidence.
  const mark = cliOutdatedMark(verdict, cli, platform);
  if (mark !== null) {
    noteOutdatedCli(error, {
      outdated: true, version: mark.version, minimum: mark.minimum,
      message: outdatedCliMessage(cli, mark.productName, mark.version, mark.minimum),
    });
  }
  return error;
}
