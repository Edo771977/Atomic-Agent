# W5.2 third review

Status: current
Owner: docs/reviews/

## 1. Keychain and live environment writers

Before the fix, all six `serve-key-keychain.test.ts` cases failed: migration and setDotenvKey moved the owner key into the keychain, a legacy manifest entry restored it on reload, and provider/integration/swarm live writers could restore it under a configurable name. The real `keychain` startup case also failed the parent/ordinary/helper/worker environment assertion. The loader now skips legacy owner entries with a name-only warning before reading the keychain value. Migration and writers never put this name into the keychain. The same case-insensitive reserved-name policy prevents generic live writers from mirroring it to the environment. Fixed-name writers (mail, Telegram, Discord and policy pins) cannot name the serve key; the remaining generic assignments construct child-local environments rather than modifying the parent. The startup, config/writer/integration/swarm regression selection passes 147 tests.
