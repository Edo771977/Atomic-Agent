# W21.2 Discord catch-up and W21.3 Telegram status

Status: current
Owner: docs/reviews/

## Discord replay

The three upstream #1843 commits are `b475df2cbe84160d6c72672acb87095c2dfa6306`, `e1c2149aa3e46971f44e63d6f52bd950e91393db` and `1c812be6df6abba5f39f329f86913823389cb1d9`. A fresh READY starts one bounded catch-up. A READY received during that run retains the earliest pending cursor snapshot for its gateway generation. RESUMED continues to use Discord's normal event delivery.

Only ordinary text in a one-to-one DM qualifies. Before reading history, the adapter requires a configured owner, the running bot, matching live channel/session origin and birth, a public resumable session and permitted channel egress. Discord channel metadata must identify the same DM and its sole recipient. A previously shared, switched or legacy pointer lacks this binding. No guild, group, thread, attachment, command or pairing replay is enabled. Normal live mentions still support the source's stop, cancel and status words. The runtime checks public visibility, birth and the channel's narrowing admission callback again under the turn FIFO. Replay replies use text only.

Offline mode stops new catch-up work before cursor access or REST. Eligibility is rechecked before a page and before delivery. A REST history page is bounded to 1 MiB and recipient metadata to 16 KiB. Each READY considers at most eight recent eligible channels, sequentially, at most five pages of 100 rows per channel and up to 20 retained messages delivered oldest first. Messages older than 24 hours, future rows and content over 8000 UTF-8 bytes are excluded. Traffic outside these limits can be skipped.

The session cursor stores identifiers and watermarks for up to 32 channels. A matching live or historical message is reserved before dispatch, using a flushed temporary file and atomic rename under the channel's single-consumer lock. The 64 most recent reserved IDs per channel and an eviction watermark cover overlapping READY snapshots. Failure to reserve prevents automatic dispatch. A crash after reservation can lose that message. The cursor holds no message text and is confined to a 512 KiB read. Full power-loss durability of the directory rename depends on the filesystem.

## Telegram status

Upstream #2048 `72d7ad95065995cf0c40c1c610124f6c09b2cb25` is adapted to add only `bot.username` for the authenticated serve-key owner while the bot is up and has a valid cached username. Named roles, the launch token and requests without authenticated owner identity keep the previous projection. Reading status does not contact Telegram. Fixed error codes, owner PID policy and `Cache-Control: no-store` are preserved.

## Checks

The [catch-up unit tests](../../src/channels/discord/discord-catch-up.test.ts) exercise offline admission, age limits, pagination and bounded delivery. The [adapter fixtures](../../src/channels/discord/discord-channel-catch-up.test.ts) use a fake gateway and REST responses to check DM scope, overlapping READY events, restart state and the unbound historical cursor. The [cursor tests](../../src/channels/discord/discord-message-cursor.test.ts) reopen temporary storage to verify reservation across a newer watermark. The [runtime queue test](../../src/runtime/composition/runtime-turn-service.test.ts) verifies a changed birth before the simulated turn. The [Telegram status tests](../../src/http/route-telegram-channel.test.ts) use an in-memory handler and cached fixture identities.
