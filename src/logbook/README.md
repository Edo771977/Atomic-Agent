# Logbook prerequisites

Status: current
Owner: src/logbook/

This partial import contains only pure [settings parsing](logbook-settings.ts) and [preference validation](logbook-preferences.ts), from upstream #1909/#2098/#2143. It does not read or write settings or notes, capture screens, run a model, register routes/tools, or create tasks. There is no runtime consumer or opt-in surface. A parsed enabled flag is data, never persona consent.

Malformed/oversized app exclusions or title-only lists make parsed settings disabled. Preference edits reject more than 50 nonempty apps and names over 200 UTF-16 units before an edit is applied; invalid edits are not silently truncated. Missing fields preserve previous values. The inherited interval/retention normalization and standup clock parsing remain pure.

Before activation, capture needs the persona mechanism, app/retention consent, pause/lock/incognito/worker refusal, protected state paths and quotas. Note reads and query/cloud projection need memory-disabled, read scope, actual provider/egress admission, masking, taint and nonce frames. Stored state must remain under the verified state directory. Nothing in this slice satisfies or bypasses those future IO checks. The remaining capture/store/query/CLI/runtime parts of #1909/#2098 and #1936/#2044/#2139 remain pending.

Checks: `npx vitest run src/logbook`; `npm run lint`; `npm run imports:check`; `npm run docs:check`.
