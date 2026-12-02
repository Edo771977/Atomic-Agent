# Remote chat adapters

Status: current
Owner: src/channels/

This area owns remote chat adapters. Read [AGENTS.md](AGENTS.md) before changing it.

## Entry points

- [Forking a Telegram owner DM](docs/adapters.md#forking-a-telegram-owner-dm) covers the command and its visibility rules.

- [channel.ts](channel.ts) — the shared `Channel` / `ChannelDefinition` interface
- [channel-catalog.ts](channel-catalog.ts) — the list of adapters beyond Telegram and Discord
- [channel-registry.ts](channel-registry.ts) and [build-extra-channels.ts](build-extra-channels.ts)
- [model-command.ts](model-command.ts)
- [model-switch.ts](model-switch.ts)
- [chat-session-map.ts](chat-session-map.ts)
- [reconnect-backoff.ts](reconnect-backoff.ts)
- [Telegram adapter](telegram/README.md) and [telegram-channel.ts](telegram/telegram-channel.ts)
- [discord-channel.ts](discord/discord-channel.ts)
- [signal/index.ts](signal/index.ts) — Signal through a user-run signal-cli daemon
- [slack-channel.ts](slack/slack-channel.ts) and [slack/index.ts](slack/index.ts) (Slack, Socket Mode)
- [imessage-channel.ts](imessage/imessage-channel.ts) — iMessage on macOS through the external `imsg` CLI
- [matrix-channel.ts](matrix/matrix-channel.ts) — Matrix, unencrypted rooms (ATO-632)
- [googlechat-channel.ts](googlechat/googlechat-channel.ts) — Google Chat over Pub/Sub pull (ATO-506)
- [msteams-channel.ts](msteams/msteams-channel.ts) and [msteams/index.ts](msteams/index.ts) (Microsoft Teams, Bot Framework; setup in [docs/msteams.md](docs/msteams.md))

## Ownership and dependencies

Each channel adapter owns its connection, pairing/control state and outbound delivery. `sendOwnerNotice(text)` on the Telegram and Discord channels sends one plain message to the paired owner (Telegram owner id, Discord first allowlist entry) only while the channel is up; it never queues and never throws. The [approval-pending reminder](../notifications/README.md) is its caller. Inbound handlers translate messages into runtime turns or durable tasks; a turn refused for a constrained folder (`ChannelRestrictedError`, [provider policy](../llm/docs/provider-policy.md#egress-allowedegress)) gets the fixed `CHANNEL_RESTRICTED_NOTICE` and nothing else, and every later send of a turn (progress, reply, files, notices, approval details) asks again through [channel-egress.ts](channel-egress.ts), since a read can taint the session mid-turn. Every adapter does this, the catalog ones (Slack, Signal, Matrix, Teams, Google Chat, iMessage) too: after the turn and when binding approvals; approval bridges route decisions to the owning session. Shared backoff and sender identity helpers are used across transports. Runtime owns construction and teardown. Model commands use [shared provider persistence](../config/llm-provider-commands.ts), independently of TUI; the live switch itself ([model-switch.ts](model-switch.ts)) is shared with the HTTP `POST /api/llm/active` route.

## Task-specific reading

Read docs/adapters.md for Telegram/Discord/Swarm changes; ../approval/AGENTS.md and ../runtime/AGENTS.md for routing.

## Validation

`npx vitest run src/channels`; `npm run lint`; `npm run docs:check`. The production typecheck excludes tests; see [development checks](../../docs/development.md).

The B5b WhatsApp Web channel (#1672) is deferred: Baileys/protobufjs add install hooks, inbound text is unframed, and auth/QR paths are outside the protected inventories. No dependency or runtime/turn-controller change is imported. [B5 review](../../docs/reviews/b5b-whatsapp.md).

[Linear admission](linear/README.md) (W22.1/#1840) is a partial pure verifier, not a registered adapter. It opens no listener, reads no credential, starts no turn and publishes nothing. Activation remains held pending session/taint, credential, policy/egress and local-human publication gates.

[Session grant offers](./approval-session-grants.ts) share their scope labels across Telegram, Discord, Slack and Teams. [Grant context](./approval-grant-context.ts) checks the pending request, session birth and current route.
