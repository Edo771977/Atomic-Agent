# Logbook prerequisites

Status: current
Owner: src/logbook/

This partial import contains only pure [settings parsing](logbook-settings.ts) and [preference validation](logbook-preferences.ts), from upstream #1909/#2098/#2143. The separate read-only [day reader](logbook-reader.ts) can inspect existing notes through private host capabilities; it does not write settings/notes, capture screens, run a model, register routes/tools, or create tasks. There is no runtime consumer or opt-in surface. A parsed enabled flag is data, never persona consent.

Malformed/oversized app exclusions or title-only lists make parsed settings disabled. Preference edits reject more than 50 nonempty apps and names over 200 UTF-16 units before an edit is applied; invalid edits are not silently truncated. Missing fields preserve previous values. The inherited interval/retention normalization and standup clock parsing remain pure.

Before activation, capture needs the persona mechanism, app/retention consent, pause/lock/incognito/worker refusal, protected state paths and quotas. Note reads and query/cloud projection need memory-disabled, read scope, actual provider/egress admission, masking, taint and nonce frames. Stored state must remain under the verified state directory. The reader refuses memory-disabled, out-of-scope paths, unverifiable owner permissions, noncanonical/link/hardlink state, changed descriptors, malformed records and day/entry/count quotas. It masks complete records before a 16,000-byte nonce-framed projection and requires taint observation. The entire logbook directory is in the shared protected-state inventory. Permissions in unit fixtures are injected, not native ACL observations. No reader is registered to a frontend yet; CLI #1936/#2139 needs a host read-scope capability, and cloud query remains absent without persona/egress admission. A parsed enabled value cannot create any IO or capture consumer. The remaining capture/store/query/CLI/runtime parts of #1909/#2098 and #1936/#2044/#2139 remain pending.

Checks: `npx vitest run src/logbook`; `npm run lint`; `npm run imports:check`; `npm run docs:check`.


Construction now performs no state-directory observation. Each day read checks memory-disabled and cancellation before canonicalizing the state directory; disabled memory therefore performs no stat, realpath or ACL probe. Before this follow-up, construction observed the state directory before the read-time memory-disabled check. The host must canonicalize its read-scope roots (including Windows case and native 8.3 aliases); the callback receives the canonical day path. The state directory itself must be owner-only 0700 on POSIX, not merely logbook/; Windows requires the corresponding verified owner ACL. Permission failure only on logbook/ also refuses. No frontend or capture/query consumer is enabled.
