# Protected IMAP connection prerequisite

Status: current
Owner: src/imap-mail/

The first partial #1719 slice provides a [bounded TLS LOGIN probe](imap-connection.ts) using [reference-only configuration](../config/imap-connection-config.ts). It is not registered in runtime, webhook config, HTTP, CLI, tasks or scheduler. It authenticates and closes; it exposes no mailbox data or command transport. Upstream at 20efc5861 has no SMTP sender; no send surface is added here.

Credentials are read only from the OS keychain, under a configured IMAP_*_PASSWORD name. Inline passwords, passwordEnv, owner/provider keys and general environment fallback are refused. This slice supports printable ASCII LOGIN credentials only; XOAUTH2, Unicode literals and dotenv fallback remain pending. The default keychain warning callback is suppressed so raw native errors cannot reach logs. Public failures use one fixed message without a cause, server text or credential.

Before credential access, after acquisition, at TLS readiness and before each protocol write, the probe checks verified OS operator provenance, live offline state and the host-owned exact host/port admission callback. That callback must deny workers and apply the owning project egress policy; it is not caller-supplied actor metadata. The host supplies an abort signal covering shutdown, policy/offline revocation and ownership loss. The probe has a 30-second ceiling and always closes; long-lived IDLE is absent. Default network checks are never taken from config. Test dependency injection is trusted composition only.

Implicit TLS is mandatory, certificate authorization stays enabled and TLS 1.2 is the minimum. Plaintext/STARTTLS config and port 143 are refused. Greeting lines are capped at 4096 bytes and all peer status bytes at 16384; no server response text is surfaced. There is no SELECT, FETCH, attachment save or memory/prompt projection.

Next ordered slices:

1. Complete runtime-owned admission and credential enrollment/config persistence before activating this probe. Keep protected inventories and child environment filtering; no arbitrary password variable reaches descendants.
2. Bounded message/header and attachment decoding: count and byte caps before allocation, no disk save without read scope, nonce framing and outside-content callbacks before prompts/tasks. Preserve memory-disabled and scope on any memory operation.
3. Any future SMTP send needs exact configured host admission, TLS, a fresh explicit approval even under auto/saved allow, bounded attachments and cancellation. The current upstream has no sender to import.
4. #1719 polling/IDLE and #1702 tasks need lifecycle ownership, offline cancellation, quotas across reconnects and paused tasks for unverified senders. A From header or the mailbox owner address is not proof of a person.

Tests: [connection contracts](imap-connection.test.ts) and [real registered child](imap-connection-native.test.ts). Run `npx vitest run src/imap-mail src/config`; `npm run lint`; `npm run imports:check`; `npm run docs:check`. No mail is fetched or sent by the tests.
