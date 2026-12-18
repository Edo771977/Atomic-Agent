# How this fork differs from upstream

Status: current
Owner: docs/user/

This fork (Edo771977/atomic-agent) starts from [AtomicBot-ai/atomic-agent](https://github.com/AtomicBot-ai/atomic-agent).

For the merged state, switches, approvals and platform limits of LSP, Linux accessibility, scenario replay and local apps, see [local opt-in tools and host APIs](local-opt-in-tools.md). These APIs do not imply a model tool, recorder or app opening UI. The guide distinguishes the Linux-only isolated LSP lifecycle from legacy diagnostic read limits and does not describe open proposals as shipped.

Local media-text is a [human-only opt-in terminal command](local-opt-in-tools.md#trascrivere-un-file-audio). It transcribes audio and reads static PNG/JPEG text with installed Tesseract and local ita/eng data by default. For one audio file, `/media-text --lang it "voice note.ogg"` selects a single whisper.cpp code with an installed model and no download. Omit the option for automatic recognition. For images, `/media-text --lang fra+eng "project notes.png"` selects up to three installed languages for one request. The command rejects deceptive media names and supports multipart language codes and a validated external TESSDATA_PREFIX after consent. OCR requires one file approval and has no download or provider path. The masked text starts in the open terminal chat. With `/media-text attach`, the person can include it as untrusted text in their next ordinary user message.

The opt-in `/scenario export` command writes one canonical definition to a new project JSON file. Importing it with `/scenario save` requires fresh trust before replay. Optional text, integer, decimal, code and enum constraints travel with the definition. The private TUI asks for typed input before any page action. Older agents reject typed definitions.

Browser scenario replay now has a human-only [opt-in TUI consumer](local-opt-in-tools.md#browser-scenarios-in-the-tui), disabled by default. It reuses the owning session's turn lock, scope, egress, taint, cancellation and approvals; content trust never replaces browser approval. A version 1 `text` step checks a unique, exact static message in the main frame. A separate v1 `value` step compares a native field with a literal or a typed non-secret parameter using NFC only. Sensitive fields are excluded. Both steps reject iframe matches and omit the final page view. Private parameters have no saved defaults or history. Model tools, sidecar endpoints, recorder and screen steps remain absent from this consumer.

## Decisioni del proprietario — notte 18

Attività reale **12 dicembre 2026**, base main `179e99ea02`. Questi stati operativi
sostituiscono le proposte della notte 17 e i residui storici riportati più sotto.
Le categorie del censimento per identità restano storiche: non certificano la
completezza di un backend o la disponibilità di un consumer. Le nuove PR sono
proposte da revisionare, nessuna viene unita da questa attività.

| Voce | Stato | Limite / motivo |
|---|---|---|
| #2001 | chiusa | Headless conserva allowlist solo restrittive, output bounded e rifiuto quando manca il consenso; non aggiunge una TTY. |
| #1756 | chiusa | I grant restano vincolati al turno; #1867 resta rinviata e subagent.run escluso. |
| #2047 sw1–sw5 | chiusa | Store/catalogo/UI restano opt-in; il renderer isolato disponibile è Linux, senza bridge runtime. |
| #555 TCP iframe | chiusa | 0 HTTP e 0 byte nei casi bloccati, ma TCP possibile e causa non attribuita; nessun altro lavoro di attribuzione per decisione del proprietario. |
| #1680 Windows | chiusa | Ultimo tentativo sotto 60/60: backend di produzione assente, conservati soltanto contratto, test e misure. |
| #1680 macOS | rinviata a macOS | Serve un host macOS reale con accessibility e fixture propria. |
| #1827 | rinviata a macOS | Le venti prove native del cache mount su macOS non sono eseguite. |
| #1905 Windows | chiusa | Decisione del proprietario del 13 dicembre 2026, dopo la notte 21: `os.code.lsp` isolato rifiuta su Windows; con `tools.lsp.enabled` il server legacy può leggere i progetti fratelli, quindi per un confine stretto tenere l'opzione spenta. Nell'AppContainer `initialize` fallisce 0/20 prima di avviare tsserver (spawn/IPC del Node installato, libuv 1.52.1). Riapertura: runtime di sistema con libuv >= 1.53 e pipe dei figli funzionanti nell'AppContainer, poi due serie 20+20 della [scala A2](../plans/windows-lsp-a2-2026-12-13.md). |
| #1905 macOS | rinviata a macOS | Confine letture legacy non provato su un host macOS reale. |
| #2047 renderer Windows | chiusa | Decisione del proprietario del 13 dicembre 2026: `app_open` resta rifiutato su Windows. Chromium confinato senza capability produce JPEG 0/20 (controllo non confinato 20/20) e il backend AppContainer di #1905 non esiste. Riaprire solo dopo la riapertura di #1905 e un rendering confinato positivo. |
| #2047 renderer macOS | rinviata a macOS | Isolamento renderer da verificare su un host macOS reale. |
| #1691 click Linux | rinviata | API host #572 presente su main e fix #579 proposto; esposizione a un consumer resta una decisione futura. |
| #1691 testo/tasti/recorder | rinviata | Nessun consumer del click deciso; nessuna implementazione aggiunta. |
| #1855 / #1867 | rinviata | Hook di sessione e seguito fan-out restano rinviati; consenso persona congelato. |

Nessuna voce resta in corso: non ci sono stime residue. Le voci rinviate a macOS
richiedono un host macOS reale; le altre rinviate attendono una decisione sui consumer.
Persona #1624/#1671/#1576/#1642/#1661/#1670/#1708/#1877/#2072: consumer spenti e
broker non costruito. Le 15 esclusioni #475 restano definitive; #437,
project-path-rules e preferiti cloud non sono modificati.

See [imported APIs without a production consumer](imported-without-consumers.md)
for the separate future exposure decisions; no feature is enabled by that list.

Shell and verification executions now have registered runtime process identities. The CLI checks ancestry/start time or the runner's Windows Job Object independently of environment variables, retains hard child refusals, and routes sensitive operations to the existing agent ApprovalGate for one-shot consent. A textual guard's decision is reused once for that execution. An unavailable/headless consent channel refuses with exit 77. Linux subreaper adoption, the fallback/macOS double-fork limits, Windows helper/WMI limits and the same-account/namespace boundary are detailed in the [CLI runtime contract](../../src/cli/docs/tool-runtime-boundary.md). The merged #307/#320 textual rules are unchanged. The 64-bit Windows helper emits its Win32 bindings in memory without an external compiler, DLL cache or shared broker, preserving separate jobs and owner ACLs.

Shell `until` (#1792) watches the next matching output line after the existing command guard and approval. It preserves session job ownership, kept-job cleanup and the attested process-tree runner, with no TTY. Patterns are case-insensitive, limited to 128 characters and 16 alternatives, and exclude groups, quantifiers and backreferences; unread output is capped at 200 lines of 512 UTF-16 units, with oversized lines discarded. No idle wake, TTY input or new grant is introduced. [Shell contract](../../src/tools/os/shell/README.md)

## Deliberate exclusions (owner decision, 8 December 2026)

The nine surfaces below remain absent by [owner decision #475](https://github.com/Edo771977/Atomic-Agent/issues/475). Their existing absence tests stay in place. Mentions and logbook are open for staged imports. See the [scope and import criterion](fork-scope.md).

| Surface (alphabetical) | State and prerequisite |
|---|---|
| Browser take-over (#1679) | Excluded by owner decision #475; no automatic reopening. Human hand-back, restart/cancel and retained profile/tab/read scope need a separate design. |
| File index (C4a; #1697 and the document-index part of #2080) | Excluded by owner decision #475; no automatic reopening. Protected inputs, secret admission and canonical chat scope remain prerequisites. |
| Guest channels (#1863) | Excluded by owner decision #475; no automatic reopening. Attested guest identity and isolated sessions without owner memory, secrets or grants remain prerequisites. |
| IMAP/SMTP mail | Mailbox monitoring is outside the fork’s project scope (#475). |
| Install-page attribution (#2259) | Excluded by owner decision #475; no automatic reopening. Analytics consent, opt-out, offline and incognito handling remain prerequisites. |
| Llama external servers (B7b3; #1562, #1563, external part of #1745, #1834) | Excluded by owner decision #475; no automatic reopening. Authenticated probes, egress/offline and peer/budget admission remain prerequisites. |
| MCP sandbox (B6b; #1630 and MCP part of #1827) | Excluded by owner decision #475; no automatic reopening. Native sandbox evidence and protected process inventories remain prerequisites. |
| Subagent.run (C1e; #1733 and subagent parts of #1766/#1819) | Excluded by owner decision #475; no automatic reopening. Unknown cloud prices and active-child accounting remain prerequisites. Fusion adaptations remain present. |
| Telephony (B5c; #1704 and follow-ups) | Excluded by owner decision #475; no automatic reopening. Call approval, offline/child limits, credential scrubbing and costs remain prerequisites. |

## Last sync with upstream

The fork was last brought in step with upstream on 17 November 2026:

- `main`: [#57](https://github.com/Edo771977/atomic-agent/pull/57), a one-time merge of upstream `main`, tracked in [#56](https://github.com/Edo771977/atomic-agent/issues/56).
- The desktop line: [#61](https://github.com/Edo771977/atomic-agent/pull/61), upstream `desktop-v0.0.9` merged into `desktop-main`, tracked in [#59](https://github.com/Edo771977/atomic-agent/issues/59).

After that merge, the upstream batch [#1740](https://github.com/AtomicBot-ai/atomic-agent/pull/1740) comes in one change at a time with `git cherry-pick -x`, in the series of [#233](https://github.com/Edo771977/atomic-agent/issues/233).

- Each imported change has a review and tests that failed before the import.
- Changes that do not yet meet the fork's rules (credentials, external content that starts turns, external protocols) are held back. Each one has reproducible evidence in `docs/reviews/`.
- [upstream-2026-11-triage.md](upstream-2026-11-triage.md) records, for each upstream change, whether it was imported, with which pull request, or why it is held back.

W1.1 selectively imports upstream #1776 and #1788: a static own-computer persona line and an offline RAM bench fixture. The fork uses a fictional 16 GiB computer described only by computer.json in the temporary workspace; the checker reads captured replies and constants, not host hardware or outside files. The model matrix and profiles remain those of main. No dependencies or install hooks change. Four-mode pre-port byte comparisons and independent-session checks guard the stable prefix. [Verification](../reviews/w11-verification.json).

W1.2 imports only the model-routing regression tests from upstream #1864/#1908 and removes their four resolved type-debt entries (five diagnostics), confirmed by typecheck:tests:reduce on the fork. The escalation test maps upstream turnModel to the existing fork model/pinModel fields. Fork fixture levels, team member selection, receipt attribution and production code are preserved; no C1/B7b prerequisite is imported. Both new tests pass on main and fail under temporary assertion inversions. [Verification](../reviews/w12-verification.json).

W2.1 imports the complete upstream #1761 chain and #1841, after C1 landed. Serve marks its quit before closing connections; cancellation records that distinction at the abort boundary so an earlier human Stop cannot become a restart while unwinding. Durable tasks retain their task-runner recovery, without a second chat Continue. Sidecar cancellation installs a fresh signal before notifying listeners, including when resuming a project. Public turns still use runTurn; the sidecar keeps one already-locked executeTurn dispatch. A final cancellation check closes the lock handover race. The shared C1/Fusion runner, process-tree cleanup and network cancellation remain owned by the fork. Sidecar failures retain typed errors internally and send fixed messages with stable categories/codes to clients, without raw stacks or local policy paths. [Import and verification](../reviews/w21-turn-lifecycle.md).

[W4.1 (#305)](https://github.com/Edo771977/Atomic-Agent/pull/305) imports upstream #1799 and #1805 with one `cherry-pick -x` per source commit. When the managed chat engine is certainly gone, requests carry no key and a 401 gets no authenticated retry; its diagnosis is fixed, without response text, cause or foreign identity. Start/load liveness, the fork’s 90/270-second wait ceilings and managed-only marker remain intact. An awaiting-exit record with verified matching identity stays until release; pre-boot records, changed start time/executable, and an unverifiable identity older than ten minutes expire without signalling a PID. The next load waits under the operation lock before opening Core, and pending records cannot provide or refresh keys, be revived by delayed status, or trigger orphan recovery. All 401 response text is discarded, including while start/load makes ownership uncertain; only a bounded closed-vocabulary provider type may survive. [Tests and adaptations](../reviews/w41-engine-state.md), [review corrections](../reviews/w41-review-followup.md). [Identity follow-up](../reviews/w41-review2.md).

W4.3a imports upstream #1953 with `cherry-pick -x`. PID signals require verified registered identity; unknown identity never authorizes a signal. Windows stop identity/diagnostic reads have a 25 s default budget for cold PowerShell, while an explicit caller timeout wins and each CIM command remains bounded to 10 s. Nonpositive read budgets return unknown without spawning PowerShell. Own-directory reclaim verification has a separate 3 s ceiling before the optional 3 s signal-free adoption probe. The injected reader is documented as trusted and test-only. Owned children, canonical paths, backend relocation, checked legacy adoption, Core ownership, record retention after failed taskkill and truthful CLI/TUI/fit warnings remain. [Seventh review and evidence](../reviews/w43a-seventh-review.md). Linux boot UUID/start ticks take priority over btime-derived epoch times, preserving records across wall-clock corrections and rejecting divergent IDs even at coincident times. [Linux regression evidence](../reviews/w43a-linux-start-id.md).

W4.3b imports upstream #1954 with both source commits and `cherry-pick -x`. CLI chat/embedding starts recover their configured port without moving or saving another port. Matching healthy servers may be adopted with the desktop ready-line format; context, growth or private cache overrides require a fresh launch. Core adoption rechecks its actual listener and registered OS start under the engine operation lock; unloaded/pending records cannot be revived. Anonymous health/catalog probes carry no managed key, cancellation is checked before mutation, and W4.3a identity readers/timeouts remain unchanged. [Evidence and adaptations](../reviews/w43b-managed-start-port.md).

W4.3c imports both source commits of upstream #1973 with `cherry-pick -x`. Transient Core records receive three bounded rereads; `core_session` prevents a false foreign-port diagnosis but grants no credential authority. The llama-server text client verifies each managed HTTP send, including retries and probes, against the registered OS start and an unambiguous listener owner; unknown/different/pending records send no bearer. Key refresh verifies before Core status and revalidates the persisted record under the engine lock afterward, without nesting status's own lock. External mode retains its configured key. Closed 401 metadata, Linux boot/start ticks, stop identity deadlines, turn ceilings 90/270 s and runTurn locking remain unchanged. [Evidence](../reviews/w43c-core-refusal.md).

W2.2 imports both fixes from upstream #1868 separately with `-x`: a scheduler with a leadership gate waits one tick before starting its sidecars, retaining the Telegram owner's priority from #1737; oversized pinned tool results receive a bounded prompt projection. The fork bounds only the body its existing renderer would show, so a head-capped `gog` result cannot expose its hidden tail. Repeated file reads share the first copy's cut and remain pointers. Shell spill pointers survive tail cuts, read paging keeps exact offsets and original line counts, and character cuts preserve surrogate pairs. Observed leadership loss aborts sidecar polls; the tick delay remains a timing mitigation rather than cross-process fencing. Stored transcripts, local output spill, incognito's no-spill behavior, cloud history and stable-prefix bytes keep their existing contracts. [Verification and W2.1 deferral](../reviews/w2-scheduler-packer.md), [review corrections](../reviews/w2-review-followup.md).

W2.3 imports both #1928 commits separately with `cherry-pick -x`. Each delivered file event commits its hashed receipt and task together in tasks.sqlite before rechecking leadership, so a pending debounce is not lost during handover. The fork replaces upstream's expiring, fail-open file claims with a durable transaction: a crash or insertion error cannot leave a claim without its task or a task without its claim. Receipts have a 24-hour TTL, are pruned at startup and scheduler ticks, and are removed with file unlink or task deletion/purge/cancellation. They store hashes rather than plaintext paths. Owner/Telegram priority, per-term cancellation, stored read taint and W2.1 turn locking remain in place. Existing-file startup behavior is unchanged; events missed while watchers are offline are not replayed. [Review corrections and verification](../reviews/w23-review-followup.md).

[W10.1 (#325)](https://github.com/Edo771977/Atomic-Agent/pull/325) imports upstream #1830 and #1833 separately with `cherry-pick -x`. Only Ollama Cloud receives visible thinking-tag replacements in outgoing text and tool arguments; stored history, the TUI and stable prefix bytes stay unchanged. Memory note content uses reply-text in the production root-array grammar. Runtime neutralizes control markers and bounds raw and normalized note length even without GBNF; disabled notes remain unavailable. The fork retains W4.2 model/wire selection, Privacy Shield, retry admission and request budgets. [Verification and adaptations](../reviews/w101-text-gbnf.md).

W10.2 imports upstream #1837 with `cherry-pick -x`. Repair prose is a reply; executable repair content needs a complete JSON value or native tool calls, so JSON examples inside prose cannot dispatch tools. The fork continuation rewriter, bounded explicit repair attempt, name refusals and production root array remain. Closed grammar-origin tags carry no model text.

W10.2b partially imports upstream #1947 with `cherry-pick -x`: the repair notice reaches the server template's `chat.user` as well as the flat and native prompt shapes. The fork also reapplies the notice after its actual-link context rebuild, using that link's transport and preserving prefix/hash, schemas, policy/window metadata, cancellation and output caps. The final prompt and actual schemas are checked again against the selected window and reply reserve before sending; no content is dropped to make them fit. The notice itself is never execution or format evidence. The repeated-empty-answer reporting suppression and its documentation remain deferred to W31; no analytics behavior changes. [Port scope and fail-before evidence](../reviews/w102b-repair-template.md).

W10.3 imports upstream #1862/#1879 with source trailers after W10.2b/#365. The fork bounds the breaker summary to one completion, keeps cancellation and cost/step metadata, requires complete text-call evidence for that summary and leaves finalReport authorization unchanged. Unparsed tagged output cannot dispatch recovered text calls; native provenance is recorded only after the actual adapter accepts it. Independently supplied native calls retain truthful receipts, and quoted fences must match. The HTTP loop_stopped frame uses the existing token/chat/taint boundaries. [Source map, scope and test-first evidence](../reviews/w103-loop-reply.md).

W10.3a imports all three source commits of upstream #1981 after #375. Cut notices distinguish reasoning, tool arguments and text, while retry/cap/cancellation budgets stay unchanged. Consecutive cuts use the previous attempt without losing the original raised-cap provenance. Only a repeated truncated model loop is omitted from capture; canonical transport/grammar/tool failures still report and traces/events remain. External tags are closed enums, with no cut tool name or raw response. The #1947 repeated-empty filter remains deferred to W31. [Source map and test-first evidence](../reviews/w103a-truncation.md).

W40.1 proposes the private TypeScript SDK from the single #1615 source with an actual cherry-pick -x, after the #370 startup prerequisite was resolved by #372. At publication the SDK is not recorded as already imported on main. The client owns one run/event/approval FIFO, removes queued cancellation locally, waits for active cancel acknowledgement and serializes start_session replacement. Approvals require an explicit once-only decision; missing ownership, remembered grants (including serialization hooks) and inherited tool-child launch are refused. Cancellation prevents scheduled callbacks and ignores late turn data while draining control replies. Stdio omits inherited owner/launch credentials and rejects explicit forwarding of those two names; other environment overlays retain their contract. Startup owns launch before caller getters/iterators run, rejects synchronous reentry and rechecks lifetime before spawning. Frames, queued input, pending requests/deadlines, event history/backlog, approval callbacks and stderr have finite policies; errors use closed messages. The real compiled-sidecar regression uses synthetic offline state and a scripted loopback responder. Public runTurn, locked executeTurn, C1/Fusion ownership and CLI remain unchanged. Root/SDK builds and SDK test types run before Vitest without concurrent dist writers. [Proposal, provenance and gates](../reviews/w401-typescript-sdk-import.md); [historical deferral](../reviews/w401-typescript-sdk.md).

These imports are new commits, so GitHub's "commits behind" count against upstream does not go down. The triage is the reference for what is imported.

Selective imports for offline use and chat data cleanup:

- `fix/ato-1085-offline-telemetry` (`1ab6b946dbaa8e458aca8e7c675bd930e9b84b72`): drop telemetry, feature flag lookups and update checks in offline mode.
- `fix/ato-1501-delete-file-checkpoints-with-chat` (`7fb250af1a6fd7334ee3f0f553fb046669ba5f08`): delete file checkpoints when a chat is deleted. The test conflict was resolved by keeping both the fork's `TaskStore` import and the upstream `FileCheckpointStore` import.

- `fix/ato-1547-incognito-tasks-after-crash` ([#1595](https://github.com/AtomicBot-ai/atomic-agent/pull/1595)): the boot sweep removes the abandoned chat’s tasks before task recovery and keeps failed cleanups eligible for retry, including when file checkpoints cannot be removed. Fusion checkpoints and spilled outputs use the fork’s existing cleanup. W11.1 ([fork #309](https://github.com/Edo771977/Atomic-Agent/pull/309)) imports #1780 (`74396137`) for running tasks with no recorded owner, at any age. A null owner means unknown ownership; it is not evidence of a dead task owner. This rule applies after the incognito chat itself is proved orphaned. The fork retains every row when any claim has a live, unreadable or malformed owner, irrespective of age; upstream’s cancellation/age fallback is not used. Ownership and task/run/idea deletion share one immediate transaction. Secure deletion, a database rebuild and WAL truncation remove legacy page remnants; compaction runs once after the sweep, only with changed data or a pending retry. Disk-full or pinned-reader failures are warned and leave a content-free database marker for the next boot, without retaining the chat or transcript. Until a later compaction succeeds, already-deleted private bytes may remain in free pages of tasks.sqlite or in the WAL; compaction is retried automatically at every startup. Sentinel tests scan state files and exercise Fusion/spill removal and a second boot.
- W11.2 imports upstream #1857 with `cherry-pick -x`. With the default requireSharedTag=true, the link pass selects a majority (topic tag, workingDir) pair and unclaimed notes form bounded groups by the same pair. Both passes stay inside each existing constraint scope and exact stored working directory; global notes stay separate. The optional requireSharedTag=false mode partitions each link component by exact stored workingDir, keeps global notes separate, and reapplies the size floor to each group, without crossing constraint scopes. Disabled notes cannot construct the consolidator, and incognito finalization creates no memory candidates. Per-call Privacy Shield archives and the B7a1 restore deferral remain unchanged.
- W11.2b imports all three source commits of upstream #1934 with cherry-pick -x. Backoff and candidate cursors retain exact constraint scopes, project/global grouping, disabled/superseded exclusions and per-call Privacy Shield vaults. Every cluster gets its own fresh timeout-sized lease; an abstain defers only notes whose content, tags and timestamp still match its input snapshot. The upstream unarchive/setTags undo surface is not imported: B7a1 restore remains deferred. [Port and verification](../reviews/w112b-consolidator-backoff.md).
- Fusion model routing ([#1560](https://github.com/AtomicBot-ai/atomic-agent/pull/1560) and [#1561](https://github.com/AtomicBot-ai/atomic-agent/pull/1561)): legacy legs now send their configured models, and workers can escalate to a different model on the same provider. The fork retains team member selection, reviewer independence and signed receipt attribution.

Selective Privacy Shield imports:

- `feat/ato-599-privacy-shield-detector` (`31592d25ad9f28d75d60b09efdfa68f026331ba1`) and `feat/ato-1081-privacy-shield-providers` (`6a5ae1845c713bed46e0abd6f2faa0d852a8863a`) bring reversible masking to remote OpenAI-compatible providers and native Anthropic Messages. The fork reuses its known credentials and drops the in-memory archive on chat deletion, including incognito close. Enable it with `privacy.shield.enabled`. [Coverage and session behavior](../../src/privacy/README.md).
- ATO-1082 adds the TUI Privacy Shield switch and count-only status. GET /api/privacy-shield requires read scope. POST and PATCH require admin because the persisted default applies to the whole runtime. Changes take effect when each next turn begins. ATO-1083 shares the session archive across covered Fusion cloud calls. Local providers in auto mode receive original values, and incognito uses a private archive that is removed on close. [Toggle](https://github.com/AtomicBot-ai/atomic-agent/pull/1695) · [Fusion](https://github.com/AtomicBot-ai/atomic-agent/pull/1689)

- The HTTP/TUI toggle and the shared Fusion planner/worker archive are deferred.

Earlier upstream PRs came in as batches:

- [#24](https://github.com/Edo771977/atomic-agent/pull/24): 14 upstream PRs (Fusion, local models, approvals, costs, router).
- [#26](https://github.com/Edo771977/atomic-agent/pull/26): batch 2 (local models, pricing snapshot, memory, `/resume`).
- [#27](https://github.com/Edo771977/atomic-agent/pull/27): batch 3 (agent fixes, engine wait, reasoning level, memory flush, superseded notes).
- [#28](https://github.com/Edo771977/atomic-agent/pull/28): batch 4 (offline mode, incognito chats, chat ops, provider presets).
- [#41](https://github.com/Edo771977/atomic-agent/pull/41): batch 5 (`browser.debug`, `ask_user`, LSP diagnostics, skill bins, settings reference, per-turn model).

Anything upstream published after 17 November is not here until it is imported.

The fork imports mandatory `serve` authentication from upstream commit `8e2e65b7c3650d249ec782e8b2fbadf9a3635ffa`. The fork authenticates model discovery and its own project routes, excludes the serve key from agent subprocesses, and accepts explicit keys from stdin or a file. Signed tunnel deliveries without the serve key use `/webhooks/{name}`. See the [HTTP guide](../../src/http/README.md), [upstream triage](upstream-2026-11-triage.md), and [#187](https://github.com/Edo771977/Atomic-Agent/issues/187).

W5.2 imports both upstream #1849 commits separately with `-x`. The existing scoped serve-key registration now feeds the shared process masker used by compression, step persistence, logs and traces as well as #281 export/report paths. Environment, protected-file and stdin startup sentinels include real HTTP authentication and shell/MCP/helper/worker inheritance. Windows stdin closes its consumed pipe without the POSIX-only descriptor-zero reservation. Removing the environment entry does not erase the OS launch block or repair #235 inherited-owner authorization. Dotenv/keychain reloads and live writers cannot restore the owner variable; ignored dotenv values remain masking-only runtime secrets. Deep content is retained without a known-secret list. [Evidence](../reviews/w52-serve-key.md); [third review](../reviews/w52-third-review.md). The shared environment catalog also includes configured masking snapshots and active registrations for every consumer, including durable-memory guards and persisted step details. Deep subtrees are withheld only when a usable known value is actually present. Legacy keychain values are masking-only outside serve, with one notice per process. [Fourth review](../reviews/w52-fourth-review.md). Configured snapshots use inferred-secret admission so weak placeholders do not alter ordinary content; active serve credentials remain masked. [Fifth review](../reviews/w52-fifth-review.md). Snapshots trim surrounding whitespace and use ordinary inferred substring matching; empty values skip the weak notice. [Sixth review](../reviews/w52-sixth-review.md).

Named HTTP tokens port upstream ATO-583. The fork keeps the serve key as the owner credential, separates human decisions from ordinary agent work, and assigns scopes to fork project and memory routes. Only the person's CLI issues or revokes tokens. The registry is owner-only, stores token digests and is protected by the same tool policy as the serve key. [HTTP roles and route matrix](../../src/http/README.md#named-http-tokens)

A launch token acts as `member` limited to the six compatibility routes on the bound serve PID, while the launch process is alive (the client lifetime). It authenticates possession: any local process that knows the token can use it, including `curl` from another shell. The PID/start-time binding limits its lifetime, not the calling process.

W15.1 imports the three commits of upstream #1796 with separate cherry-picks. `atag launch` gives Claude Code, Codex and OpenCode a restricted process-bound named token instead of the owner key, filters the client environment with W5.1b's credential rules, and revokes the token on exit/error/signal. It refuses old servers that cannot enforce the binding and sends owner probes only to loopback without redirects or userinfo. New launch-owned servers refuse invisible approvals; reused current servers keep their settings. B1, egress, read scope, input protection and incognito remain enforced at the server. Secrets/OAuth #260/#261 stay deferred. [Launch contract](../../src/cli/README.md#launch-another-coding-cli).

W15.2 imports upstream #1816 with `cherry-pick -x`. Headless JSON, model pins and resume retain the fork project gates and public runtime.runTurn path. Resume filters visibility before transcript reads, reserves ownership atomically and rechecks it under the turn lock; tool children cannot start operator runs. JSON masks credentials, property keys and absolute filesystem paths before serialization. The configured per-turn model refusal, B1, consent, read scope and conservative project auto-approval stay enforced.

W20.1 base imports both commits of upstream #1859 separately with `cherry-pick -x`. Telegram offers the TUI's session category/shape grants through the existing ApprovalGate, only for the paired owner's real offered button and a still-current request, chat/message, birth, route, owner and egress context. Reset, revocation, expiry and changed bindings retire an offer; same-owner reconnects retain it. Existing one-off decisions and saved rules are preserved. B1, scoped grantKey, protected inputs/secrets/config and worker refusal still take precedence; no permanent grant or new model, bearer-token or launch consent path is added. Long button labels retain their scope suffix (#1922). An owner change retires the bridge even between pollers. The fork command stays in the paired owner's direct message (#405), so the upstream forum-permissions hint does not apply. #1938 and #235/#266 remain separate. [Source map and tests](../reviews/w201-telegram-session-grants.md).

W15.3 imports the two upstream #1904 sources separately with `-x`, after #351. The first subscription turn checks only `--version`, capped at 3 s with child cancellation, using the same binary and the fork's finite credential filter. Only the trusted adapter's own seat token may pass; owner, launch and other provider keys remain excluded. An old CLI produces advice in status, the provider wizard and invocation failures, without changing provider/model selection or triggering login, refresh, installation or update. Cancellation and offline mode are rechecked after preflight. There is no separate Windows minimum. [Provenance, tests and limits](../reviews/w153-cli-version-probe.md).

W15.3a imports both upstream #1965 sources with `-x` after #400. Missing CLI messages give the platform's install command and binary path setting; exit 127 and GNU env's quoted Node failure get closed diagnostic reasons. macOS/Linux runners append the known toolchain PATH folders without changing existing precedence or adding non-interactive switches; Windows lookup stays unchanged. The finite vendor filter and trusted-adapter OAuth boundary apply to both buffered and streamed execution. Account suppression still requires confirmed diagnostics, and generic spawn/127 failures remain reportable. [Evidence and adaptations](../reviews/w153a-cli-path.md).

W15.3b imports upstream #1970 after #400 and #413. The chat notice reuses the bounded version probe and provider selection, derives fixed names and platform update commands from bounded version evidence, skips incognito and ephemeral turns, and reaches HTTP only on the owning extensions-enabled chat stream. The notice offers commands for the person to run. [Source map and checks](../reviews/w153b-cli-outdated.md).

The B2 import of `GET /api/discord/channel` exposes status with read scope: no bot identity, no token, no user IDs or message content, and no raw `lastError`. Discord and Telegram return fixed `channel_error` / `channel_locked` codes and `Cache-Control: no-store`; named tokens see only `{ where: "this_computer" }` for a local competing poller, without its PID. The owner can see the PID in `otherPoller`.

The installable phone panel has an explicit Public read exception for fixed static files: `/panel`, `/panel/app.js`, `/panel/manifest.webmanifest`, `/panel/icon.svg` and `/panel/icon-180.png`. They contain no key, chat data or configured host/port; manifest navigation stays `/panel` without query or fragment. They use no-store and restrictive security headers, with document restrictions also on the SVG. No service worker or external CDN is added; data APIs still require authentication. The runtime offline switch adds no outbound requests for these resources, and the local listener must remain reachable. [Panel and route matrix](../../src/http/README.md)

[W12.1 (#326)](https://github.com/Edo771977/Atomic-Agent/pull/326) imports both commits of upstream #1907 with separate `cherry-pick -x` commits. vision.describe follows the turn model through the fork dispatcher and refuses unavailable or text-only routes without remote fallback. Provider/host policy and read taint apply before opening an image; local-only, offline and Privacy Shield turns refuse remote image bytes. The loaded endpoint/protection snapshot is used, and admission repeats before physical sends. Every provider uses the same URL locality classifier for image admission. Only an explicit provider/model local mode or a run mode selected/configured as local refuses public destinations; a derived local posture permits the image to follow text to that same public provider. Genuine private LAN/wildcard/Docker servers remain usable, and offline remains loopback-only. Forced Shield on refuses image bytes even on a local gateway; provider Shield off is honored for pixels as for text, while other controls remain active. llama-server image prompts use fresh Shield archives like compatible providers. Image links are checked through real targets, preserving taint for both paths, and descriptor reads verify the file identity sealed at admission. Already-present hard links have the documented inode-provenance limit. Missing files return a clear non-retryable result; capped descriptor reads consume at most maxImageBytes plus one even if the file grows. Text resolution is unchanged from main, including legacy-local and inherit; separate vision admission uses explicit choices. Version 81 removes old automatically saved local defaults, preserving cloud text modes; new connections retain cloud defaults as on main, omit inferred local defaults, and old imports drop only redundant local settings; current-format imports preserve explicit choices. An old manual local choice equal to that default must be selected again after upgrading or an approved version downgrade; downgrade refusal remains deferred. General turn modes, catalogs, route notes and text link model-mode resolution remain as on main; image-only admission resolves local posture with the turn pin and the actual served model. A 19-case HTTP/runtime corpus is checked against snapshots generated on main; an absent loaded Shield override remains auto until provider reload. Special-file aliases, read versus disk sizes and nofollow races have distinct errors. Images share the owning turn and daily request budgets; unpriced meter calls without reported cost remain uncharged. Incognito limits persistence, not transmission, and creates no image copies; aggregate daily-spend counters still persist. [Verification and adaptations](../reviews/w121-vision-routing.md).

Selective imports for provider and scheduler reliability:

- `fix/ato-1575-cloud-body-after-local-turns` (`53fb64392d9f5e20ecd4ac16d523c61d23ce614e`): omit empty assistant replies from native messages.
- `fix/issue-1735-scheduler-leader-overlap` (`50d34a2544e5eab09dd5b895a0118b2a07b2e6a9`): give the Telegram owner priority for scheduler leadership.

Selective imports for failover, Telegram, verification, and offline CI:

- ATO-1218 (`9e69ac17d535900eecb87ef1f8c3cbd7dbde0c9c`): invalid sampling settings stop provider failover. The fork retains its offline and folder-policy checks and pinned Fusion worker routing.
- ATO-613 (`9665023eedd858495a28cd8645deb737347ff2db`): old Telegram tool approval buttons expire. The message also covers approvals aged out of the recent-history cache, and project lesson confirmations from #179 continue through their own commands.
- ATO-1452 (`f67f29834b1b758d8466042f4cf90714a0b9e61f`): default macOS page verification tries Playwright Chromium first. Both launch paths keep the fork’s browser environment and configured browser cache.
- ATO-1507 (`e594039fc2e41ccbf2f93338b6ddbe13853f9343`): CI runs the built offline smoke with loopback only and checks for zero outbound attempts, including the telemetry, flag and update paths from #188.

The official installer (`curl … atomicagent.io/install`) and upstream's release packages install upstream's code, without any of the changes below. To use this fork:

- Build it from source with `npm ci && npm run build && npm link`.
- For the desktop app, use the `desktop-<platform>` artifact of the fork's **Desktop packages** workflow on `desktop-main`.

Everything below exists only in this fork. Links are to the fork's pull requests.

W27.1 ports upstream #1831 as local usage history with atomic-agent usage. Provider-reported cost and estimates stay separate; session seeds, worker forwarding and resumed Fusion totals are not counted again. Only new text completions with a known ordinary owner can persist; incognito and unknown owners do not write history. History and its artifacts are protected and bounded, with a SQLite transaction serializing successful JSON updates and automatic crash lock release. Optional recording can omit calls on I/O failure or SQLite contention; its 250 ms busy timeout is not an end-to-end time limit. It is not a billing ledger. IDs use a declared privacy projection, and marked tool children cannot read cross-session history. No telemetry is enabled. [Source map, fail-before and verification](../reviews/w271-local-usage.md). W27.1a imports upstream #2051 through #423 with bounded v2 project/tool/session aggregates, counterfactual estimates and owner-only global reports, with no named-token access or new launch authority. The merged #351 OS boundary now protects global CLI/TUI reads through opaque PID/start-bound host contexts rechecked on every open/refresh; no marker, bearer role or one-shot consent can promote a tool child. [Candidate source map and limits](../reviews/w271a-usage-breakdown.md), [OS integration delta](../reviews/w271a-os-integration.md).

W27.2 imports the passive board from upstream #1884. The global list requires the authenticated owner. Per-card edits require access to the task and its ordinary session birth, with the existing admin scope. Lane, note and assignee label never affect scheduling or approval. [Source map, limits and follow-up prerequisites](../reviews/w272-passive-task-board.md).

## Mailbox-triggered tasks

The TUI lists the fork’s active shortcuts under `/help`; Ctrl+R opens the model and run-mode controls. Searching for Fusion also shows the run-mode switch. See the [terminal interface](tui.md).

Trace replay and runtime use the same local Atomic Mail address rule. See [prompt drift replay](../../src/replay/README.md).

The B5a IMAP ingress (#1702 and #1719) is excluded by owner decision #475. Earlier reviews also found that ambiguous sender headers, domain-wide auto-start and the trustFromHeader bypass can start unverified tasks, and the credential resolver does not refuse tool children. Existing Atomic Mail behavior and #240 extractor fixes are preserved. [Evidence and reopening tests](../reviews/b5a-imap.md).

## Regeneration history

W21.2 limits Discord history replay to text in a verified owner DM bound to its current session birth. W21.3 allows the authenticated owner to see the running Telegram bot's username. [Sources, bounds and tests](../reviews/w212-discord-replay.md).

W16.1 ports all five upstream #1771 commits with `-x`: `conversation.history` reads only the authenticated current birth’s valid compacted records through ordinary dispatch, with identity checked before transcript load and at completion. It retains scope/visibility, secret masking, untrusted framing/taint, runTurn ownership and array grammar, with character/UTF-8 byte and work limits. No new incognito archive, persistence or export is added. The W16.2 text-version contract is documented below. [Provenance, limits and tests](../reviews/w161-conversation-history.md).

W16.2 retains bounded alternate text replies in SQLite for an ordinary chat. Read and restore use separate scopes and a birth-bound transcript revision. A conversation-only edit can retain its final plain question and answer. [Contract, limits and provenance](../reviews/w162-reply-versions.md).

W14.2 imports upstream #1848 with `-x`, retaining the fork's privacy exclusions before text reads, cache admission and results. Writes, deletion and store close invalidate the prepared picker cache; other connections are checked by revision, including same-timestamp visibility changes. Preparation, eligibility checks and lowercasing yield between batches, including with 5,000 loaded sessions. The TUI cache stays in memory; the existing SQLite FTS stores eligible current lines only. Deferred #1570 variants and #281 export work are unchanged. Local writes refresh one ID; external revisions recheck admission while reusing unchanged text, including during partial builds. Build-owned admission prevents lost rows and duplicate IDs. Double FTS failure requests a global rebuild; checkpoints and insert-only writes notify. [Evidence](../reviews/w142-session-index.md); [third review](../reviews/w142-third-review.md).

W14.3 imports both upstream #1911 commits separately with `cherry-pick -x`. Trash is excluded from query matches and searchable hit reads; stale saves and checkpoints preserve its stored flag, including equal-clock moves. The mutation requires admin, checks private/incognito visibility before transcript loading, and runs under the turn controller plus an immediate store transaction. W14.3a imports #1969 with `-x`: normal summary pages, pins and pending rail entries exclude Trash/nonpublic chats before list admission; `/sessions --deleted` lists public Trash summaries and `--restore` rechecks birth, Trash event, scope and live-turn ownership under lock. The already stronger #341 paged implicit export/handoff selection and per-birth tombstones are retained, including incognito isolation. Numeric restores use the list actually shown in that chat birth and refuse without it, so external reordering cannot change the selected chat. New public projections also exclude legacy incognito arrays before previews and LIMIT. Existing incremental search invalidation remains; previousReplies #1570/#282 is still deferred. [24-file reconciliation and fail-before evidence](../reviews/w143a-trash-followup.md).

W18.2a ports only the canvas part A of upstream #2081: the explicitly partial S1 and two separate canvas test fixes carry source trailers. The diagnostic compiles classic inline scripts without executing them, with aggregate input/output/work bounds, cancellation and checked ownership of a new file. HTML remains data; no renderer, bridge, UI tool, HTTP frame, catalog/grammar change or PPTX refactor is imported. A precedes deferred #1821 host descriptions because it is independent. The UI grammar/summary commits and catalog INT remain deferred, with B/C/D unassigned. [Complete source/hunk map, fail-before and OS limitations](../reviews/w182a-canvas-check.md).

## Chosen folders and file search

C4a keeps upstream #1697 and its vector-scan, interrupted-scan and grammar follow-ups deferred. No chosen-folder index, /api/files routes or files.search tool is enabled. The candidate bypasses protected-input/session-read boundaries and persists credentials before masking; an inherited owner key can add a folder. Existing filesystem and document tools retain their guards. [Candidate evidence and reopening tests](../reviews/c4a-files-index.md).

C4b also defers upstream #1700 with C4a: no automatic sqlite-vec load or reranker setting is enabled. The candidate loads an unpinned writable package and admits LAN rerankers without provider/egress or secret/privacy handling. Its offline blocking and search fallbacks work; the commit adds no memory retrieval integration. [Native-loader and reranker audit](../reviews/c4b-vec-rerank.md).

## Facts from a ChatGPT or Claude export

C3a keeps upstream #1584 deferred: approval IDs can be supplied by an agent child, opaque runtime credentials survive collection, and extraction bounds exist only in the prompt. No facts extraction or save API is enabled. [Candidate evidence and reopening tests](../reviews/c3a-user-facts.md).

C3b keeps upstream #1642 and its follow-up fixes deferred with C3a. No /api/import/facts routes or background import are enabled. The candidate lacks bounded archive admission, durable job scope, memory-enabled checks and token ownership; an inherited owner credential can save. Existing guarded providers and offline transport are preserved. [Audit and reopening tests](../reviews/c3b-import-jobs.md).

C3c keeps the dependent terminal facts step (#1661) deferred. Its candidate checks every fact by default and Enter can save facts outside the only displayed page. The existing import form has no facts review until the predecessor services and explicit unchecked approval flow are established. [TUI audit](../reviews/c3c-tui-facts.md).

W41.2 adds English and Russian display strings for the onboarding introduction, provider choices and navigation. Each TUI instance resolves its own locale at startup. [Language selection](tui.md).

C3d keeps the first-run export hint (#1670) deferred because it points to that absent facts step. The hint itself is informational and starts no import or memory write; it can return once the preceding chain is ready. [Onboarding controls](../reviews/c3d-onboarding.md).

## Memory backup and entry controls

B7a1 keeps upstream #1708 housekeeping history deferred: split-merge snapshots lose the original constraint scope and disabled state, and restoration lacks a memory-enabled/operator trust contract. Existing note/profile history remains available. [Candidate evidence and reopening tests](../reviews/b7a1-memory-history.md).

CLI and TUI share an owner-only SQLite backup and a transactional merge for notes and active profile facts. The fork checks the schema, rejects backups containing detected credentials, and keeps each recovered note in its original constraint scope. The terminal lists disabled entries and can re-enable them. State changes are recorded in the memory journal for undo. The HTTP archive connection and entry toggle API are pending. See [using durable memory](memory.md).

## Separate suggestion model

C2b keeps upstream #1606 deferred, including its HTTP-400 retry and environment documentation. The candidate endpoint bypasses provider/host policy and Privacy Shield, attempts suggestions in offline mode and lacks validated credential/error handling. Existing suggestions through the configured model remain available. [Evidence and reopening tests](../reviews/c2b-next-step-endpoint.md).

[W4.2 (#306)](https://github.com/Edo771977/Atomic-Agent/pull/306) imports upstream #1870 and #1906 with one `cherry-pick -x` per source commit. Auxiliary image/audio calls resend once for a genuine temperature refusal, preserving the selected provider, endpoint, native wire conversion, credentials and physical request budget. Every send rechecks provider/project/host policy, caller egress admission and offline mode, and each describe attempt owns a fresh Privacy Shield archive. Echoed keys are removed from HTTP errors. Codex CLI refuses a client turn override while accepting entry defaults and trusted Fusion team models; Claude/cloud selection, known-model admission and independent Fusion models/reviewers remain intact. The separate next-step endpoint (#283) stays deferred. [Tests and adaptations](../reviews/w42-choice-retry.md), [review corrections](../reviews/w42-review-followup.md). [Classifier follow-up](../reviews/w42-review2.md). [OpenAI/Azure parity follow-up](../reviews/w42-review3.md).

Plugin bundle notices now describe profiles as usable by Fusion tasks; they no longer claim that profiles have not landed. `subagent.run` remains deferred. [Plugins](../../src/plugins/README.md)

## Fusion team

B7b3 keeps upstream #1562/#1563 and 81cd5a040 deferred together. The candidate's authenticated /props callback bypasses provider, host, egress, B1 and offline preflight, uses automatic redirects, and admits an unbounded response and untrusted display label. A local-llama id is not proof that an endpoint is this computer. No probe, served-label reconciliation or dependent TUI behavior is enabled. [Reproduction and reopening requirements](../reviews/b7b3-external-llama.md).

- **Roles.** Director, worker and reviewer, with the director chosen per session ([#42](https://github.com/Edo771977/atomic-agent/pull/42)).
- **A reviewer per task.**
  - It gives a structured verdict and has at most two passes; then the director decides ([#44](https://github.com/Edo771977/atomic-agent/pull/44)).
  - A periodic watch checks that a running worker is progressing and not stuck ([#45](https://github.com/Edo771977/atomic-agent/pull/45)).
- **A chat chooses its reviewer, or none.** An OpenAI Codex (ChatGPT) subscription can be the reviewer, read-only. Adding the first reviewer does not turn review on for every chat ([#72](https://github.com/Edo771977/atomic-agent/pull/72); desktop seats in [#73](https://github.com/Edo771977/atomic-agent/pull/73)).

## Fusion projects with gates

For everyday use, see the [Fusion projects guide](fusion-projects.md).

- **Brief, plan and milestones.** Each one waits for the person:
  - in the TUI and `run` ([#46](https://github.com/Edo771977/atomic-agent/pull/46));
  - in the desktop project card ([#48](https://github.com/Edo771977/atomic-agent/pull/48)).
- **Quality checks beyond tests.** End-to-end runs, automated full games, screenshots and a vision judge. A milestone report lists its criteria and attachments ([#52](https://github.com/Edo771977/atomic-agent/pull/52)).
- **Plan hints and folder checks.**
  - The plan carries hints.
  - A folder that is too broad (the home directory or a drive root) is refused as a session folder.
  - `verify` uses narrower copies.

  See [#55](https://github.com/Edo771977/atomic-agent/pull/55).
- **A new chat inside an existing project** in the desktop ([#64](https://github.com/Edo771977/atomic-agent/pull/64)).
- **Stricter gates.**
  - A milestone that cannot be verified comes back to the person.
  - The plan row's reviewer is the one that reviews that task.
  - A hard cap stops at a plan gate.

  See [#75](https://github.com/Edo771977/atomic-agent/pull/75).

### A project lives in its folder

- **The project is in the folder, not in the chat.** Brief, plan, milestones and their evidence are in `.atomic/project/project.json`, with `BRIEF.md`, `PLAN.md` and `STATUS.md` beside it to read. Deleting a chat keeps the project; a new chat in the same folder finds it, and several chats share it. The folder is meant to be committable; nothing secret is written there.
- **Your approvals and the project's progress are kept on your computer, not in the folder.** The folder's file holds what you approve (brief, plan, milestone names); which milestone runs, its runs and its evidence are kept beside your approvals. If you or a command edit the brief or the plan in the file, that gate waits for you again, and so does everything that depended on it; `--auto-approve-project` stops at such a gate. Editing a milestone's state or evidence in the file does nothing.
- **A copy starts over.** A project copied to another computer or folder opens with its brief, plan and milestones; its runs, evidence and gates start over there, and it becomes a project of its own.
- **Incognito chats keep their project in the chat** and leave nothing in the folder.
- **Two chats cannot approve the same gate twice.** The second one is told the gate was already decided.
- **Old chats move over on first open,** with their approvals, verdicts and evidence.
- **`atomic-agent projects list`** shows each project with what waits for you and what is next; **`atomic-agent project resume <folder>`** opens a chat on it at the waiting gate. A damaged file, or one written by a newer version, is reported and not opened.

### Milestone verdicts stay tied to their work

- **A material change to a milestone's work resets its verdict.** A changed kind, or a task added, removed, moved or retitled, sends it back to planned. Its old evidence moves to a short per-milestone history. Editorial changes keep the verdict: the title, the order, or a task's worker, reviewer or estimate. Work that has no verdict yet keeps its runs when tasks are only added. The plan gate says `verdict reset: <title>` ([#78](https://github.com/Edo771977/atomic-agent/pull/78)).
- **Criteria are judged when a brief is approved,** against the last approved brief:
  - A criterion whose text changed resets the milestones that cite it.
  - A removed criterion drops only its own facts and pictures, which go to history with its text.
  - A reused id starts with no evidence.

  See [#81](https://github.com/Edo771977/atomic-agent/pull/81).
- **Projects saved before #81.** Evidence for criteria missing from the approved brief is retired. If no brief was approved, all criteria evidence is retired, because nothing tells which old results still apply. The plan gate says `evidence retired: <title>` ([#84](https://github.com/Edo771977/atomic-agent/pull/84)).
- **Project decisions.** The director proposes decisions with the brief ("SQLite, not Postgres", "no new dependencies"), approved with it. Every task of the plan names the decisions it honours; the plan cannot be approved while an active decision is named by no task, and the plan gate says which. You can defer a decision (or mark it informational) from the plan gate instead (`d` on the TUI card); that is your call, kept with your approvals, and editing `project.json` cannot do it. Workers and reviewers are given the active decisions, and a milestone report lists those its tasks named, as not checked automatically. Approving a brief that changes a decision's text sends the milestones whose tasks named it back to planned, with their evidence in history ([#112](https://github.com/Edo771977/atomic-agent/issues/112)).
- **A plan reviewer before the plan gate.** With `llm.runMode.fusion.team.planReviewer` (or any `reviewers`), a model reads each plan draft against the approved brief: criteria coverage, task completeness, dependencies, size, verifiability, scope, numbers and decisions. A fail goes back to the director, at most `planReviewRounds` times (default 2); then the plan gate shows you the open notes per dimension. You can still approve over them with a note (`o` on the TUI card; the desktop card), which is kept with your approvals; a failing plan check stays a hard stop. `--auto-approve-project` never approves over the notes, nor a plan that was not reviewed (the review could not run, was skipped, no longer matches the plan after your edit, or is missing after an outside edit of `project.json`): you can still approve those yourself. In a folder limited by `projects.constraints` only a reviewer it allows is used; with none the review is skipped and the gate says so. The review's cost counts in the turn budget and has its own line in `fusion report` ([#118](https://github.com/Edo771977/atomic-agent/issues/118)).
- **A project backlog, and ideas with a condition (seeds).** Work that is not ready for the plan stays with the project instead of the chat: say "add to backlog: …" and the director records it (`project.backlog.add`), as it does for its own ideas and for later work a worker or reviewer names in a reply. An item with a condition ("when the PDF export exists") is a seed: each plan and milestone gate shows the open seeds with their condition, and the director tells you which look met. Only you promote, drop or reopen an item (`atomic-agent project backlog [folder] --promote|--drop|--reopen <id>`); a promoted item goes into the next plan through the plan gate like any change, and nothing activates by itself or with `--auto-approve-project`. Your calls are kept with your approvals, never in `project.json`, and bound to the item's text: an item edited by hand after you promoted or dropped it reads open again, and the plan gate says so (also when a promoted item was removed). The calls are refused while a turn runs on the project. Adding an item reopens no gate, and `--auto-approve-project` stops at a plan while an item you promoted waits for it. The director cannot mark an item as yours: one you asked for reads "director (from your message)". The desktop can send the same calls (`project_backlog_decision`, `POST /api/project/backlog`). The TUI card, the gate text and the desktop view count the open items; a project whose milestones are all reviewed says it is complete with the items still open ([#111](https://github.com/Edo771977/atomic-agent/issues/111)).
- **Promoted backlog items are checked in the plan.** A plan task cites the backlog items it takes in (`backlog` on a `project.plan` task). The plan cannot be approved, by you or automatically, while an item you promoted is cited by no task of a milestone that will still run; the gate names it, and a citation on a task of a milestone that already started does not count; a re-plan that drops the citation before the work ran makes the item required again. The gate, the TUI card and `PLAN.md` show which tasks cite each item, its worker gets the item's text, and a complete project names the promoted items never done. You can defer such an item from the plan gate (`edits.backlogStatus` at the gate, over HTTP and the sidecar): it stays promoted but is no longer required, and the choice is kept with your approvals. Only the items the approved plan cites are recorded as taken in by it. Deferring a decision or a backlog item at the gate makes the plan review stale, like your own row edit: its notes stay as notes on an earlier version, you can approve plainly, and `--auto-approve-project` stops ([#146](https://github.com/Edo771977/atomic-agent/issues/146)).
- **One milestone open at a time, across the whole plan.** The daily-cap estimate is computed for the milestone that approval will actually start ([#81](https://github.com/Edo771977/atomic-agent/pull/81)).
- **Run facts are bound to the criterion text they tested.** Each fact in a run's `criteria.json` records the criterion text it was checked against, and a resume uses the texts saved in its checkpoint. A fact whose text no longer matches the approved brief reads unverified, so an old pass cannot close a requirement that changed. A fact with no recorded text stands only while the brief has been approved exactly once. File times are never used ([#88](https://github.com/Edo771977/atomic-agent/pull/88)).
- **Resume accounting.**
  - A resumed Fusion run is admitted on the tasks it will actually run. Rows already finished or awaiting confirmation don't count, and that applies to the orchestrator cap too.
  - Its earlier spend is counted once per run and turn, from what the turn really counted.

  See [#88](https://github.com/Edo771977/atomic-agent/pull/88).
- **Desktop reviewer.** "Add a reviewer…" goes to the chat it was started from ([#79](https://github.com/Edo771977/atomic-agent/pull/79), [#89](https://github.com/Edo771977/atomic-agent/pull/89)). That holds when:
  - the chat changes during the write;
  - the first message is still being sent;
  - the transcript was cleared;
  - the send failed.

The B4d Monid integrations row (#1573) is deferred: a configured server named monid selects a foreign origin for the branded sign-in entry point. The generic MCP catalog entry is unchanged. [Review and reopening requirements](../reviews/b4d-monid.md).

## A2A protocol

A2A discovery and task RPC from upstream #1638 remain deferred in B3. The candidate's task projection does not enforce the fork's chat visibility and disconnecting a blocking caller leaves its task running. The flag and both routes remain unavailable, with no new public exception or role permission. [HTTP review](../../src/http/README.md)

## Chat rollback (rewind)

[W17 (#324)](https://github.com/Edo771977/Atomic-Agent/pull/324) imports upstream #1772 with one `cherry-pick -x` per source commit. `conversation: false` restores files under the existing turn lock while keeping the complete chat and checkpoint copies. Preview advertises `filesOnly`; planHash/transcriptRev, skips, damaged-copy checks, partial-restore reporting and admin/private-session rules retain the fork behavior. #1570/#282 remains deferred. [Verification and adaptations](../reviews/w17-files-only.md).

W17.1 (upstream #1983, candidate pending independent review) adds the terminal's chat-and-files / chat-only / files-only choice through the same runtime service as HTTP. Every mode reloads stored state and uses the existing turn lock. HTTP retains admin and named-token visibility rules; the local terminal remains the local operator. The terminal carries the displayed request's fingerprints through the reducer and submit callback, consumes the confirmation once and refuses missing or stale proofs; dismissal or a newer request invalidates pending previews. Preview/apply success, refusals and exceptions are scoped to their originating selection and session birth, including after switching away and back. Digests also bind session birth, so a deleted/reimported chat with identical rows and copies requires a fresh preview without exposing birthId. A rejected save reports stale/partial and preserves recovery copies and progress. Deferred #1570/#282/W16.2 remains unavailable. [Source mapping, fail-before and validation](../reviews/w171-shared-rewind.md).

- **A partial restore keeps the way back.** If any file fails, the rollback answers `409 restore_failed`, with `partial: true` and the lists of restored, deleted and failed files. The chat is not cut and the checkpoint copies are kept, so it can be retried ([#78](https://github.com/Edo771977/atomic-agent/pull/78)).
- **A file that cannot be inspected counts as a failure,** not as "not a file". That covers EACCES, EPERM, EBUSY and EIO, for example a file locked by an editor. A file the agent created is removed after a stat alone. The plan is made again inside the turn lock ([#81](https://github.com/Edo771977/atomic-agent/pull/81)).
- **`skip`.** It leaves the files the person chose exactly as they are. Paths are matched in a normalized form, case-folded on Windows. An unknown path is refused with `skip_unknown` ([#81](https://github.com/Edo771977/atomic-agent/pull/81)).
- **`acceptFailed`.** It finishes the rollback past a failure that keeps coming back ([#78](https://github.com/Edo771977/atomic-agent/pull/78)).
- **The preview's `planHash` and `transcriptRev`.** A confirm sends them back as `expectPlanHash` and `expectTranscriptRev`. If the files or the messages changed since the preview, the agent refuses with `plan_changed`. That includes a "Conversation only" rollback.
  - A file to delete is fingerprinted by its content, up to 64 MiB. Above that, or if it can't be read, it is fingerprinted by stat and flagged `contentUnchecked` ([#84](https://github.com/Edo771977/atomic-agent/pull/84), [#88](https://github.com/Edo771977/atomic-agent/pull/88)).
- **Damaged saved copies are never written back.** Each copy is checked against its stored sha256 first. A damaged one leaves the file as it is and is reported as a failure (`copy_damaged` on `/fs/restore`) ([#88](https://github.com/Edo771977/atomic-agent/pull/88)).
- **A move is not undone into data loss.** When the agent moved a file whose original it did not keep, the moved file stays where it is and is reported as `move_source_not_restored`. Before, it was deleted ([#88](https://github.com/Edo771977/atomic-agent/pull/88)).
- **In the desktop:**
  - The sheet names the files that could not be put back.
  - "Roll back without these files" shows a fresh preview with the skip list before it sends anything.
  - Retry is "Check again", with a fresh preview.
  - Late answers are bound to the sheet that asked.
  - An older agent gets an honest "Roll back anyway".
  - After `skip_unknown`, the person can stop leaving those files out and get a fresh preview.
  - Every confirm carries the preview's fingerprints.

  See [#79](https://github.com/Edo771977/atomic-agent/pull/79), [#82](https://github.com/Edo771977/atomic-agent/pull/82), [#85](https://github.com/Edo771977/atomic-agent/pull/85) and [#89](https://github.com/Edo771977/atomic-agent/pull/89).

The B4b direct ChatGPT/Copilot OAuth chain (#1578/#1579/#1707) is deferred: the candidate token store permits marked-child reads/deletes and its paths are absent from the fork protection inventories. Existing subscription CLI seats and unwired generic OAuth primitives are unchanged. [Review and reopening requirements](../reviews/b4b-subscription-signin.md).

## Local engine startup

The #1905 second slice adds an inert read-only dispatcher with native canonical URI admission, live read/secret and protected-input checks before synchronization and on each returned location. Outside targets are dropped, including hover URI segments. No tool or runtime consumer is registered. [Read dispatch contract](../../src/tools/os/fs/lsp/README.md).

The first #1905 slice supplies an inert LSP process lifecycle with explicit per-binary consent, B1 rechecks, a scrubbed environment, required closed-network confinement and process-group cancellation. Windows and macOS refuse this factory pending a closed-network backend. It has no document operations, runtime consumer or tool registration; existing diagnostics are unchanged. [Lifecycle contract](../../src/tools/os/fs/lsp/README.md).

W26.1a (#2016) estimates MoE split fit with explicit `cpuMoe: auto`, a verified Core backend, and measured free host and device memory. The Qwen 3 Next 80B-A3B catalog entry can be inspected offline. Explicit context takes precedence. An unflagged fallback restores the first fit and its slots within the original deadline.

B7a5 imports the ATO-421 TUI startup marker with prerequisite ba8bf8343. The fork retains its engine wait ceilings, avoids assigning lock ownership to a pre-lock marker, and covers a first start before the models directory exists. Error and cancellation cleanup are tested. [Review](../reviews/b7a5-start-marker.md).

W3.1 imports upstream #1777/#1798. Core's downloaded-binary check reports fixed explanations for missing binary, denied execution, wrong architecture, missing/failed library, busy port and early exit; its existing 15-second deadline has a fixed timeout reason. No process stderr, message, path or raw cause is retained. An idle Core keeps Studio's loaded diffusion model and releases Agent's lease; it shuts down after unload or when the module is absent. Real disposable processes cover shutdown and startup-marker cleanup after death. Fork wait ceilings, LocalEngineDownError and the B7b3 deferral stay intact. [Verification](../reviews/w31-core-install-idle.md).

## Local workers

Headless tool lists (#2001 wave 1) restrict CLI turns and Fusion workers through dispatch filters. B1, read scope and unavailable approvals still refuse admitted tool names; malformed or unmatched patterns start no turn. The second #2001 wave adds bounded in-memory stdin context with no approval reuse, and ephemeral runs use the incognito lifecycle without memory/history. Native FIFO tests cover Windows named pipes and POSIX FIFOs; schema and usage follow-ups remain separate.

- **Reasoning.** Local workers' reasoning is bounded by default ([#6](https://github.com/Edo771977/atomic-agent/pull/6)).
- **Self-checks.** Workers check their own work, and a failing check's output reaches the retry and the orchestrator ([#7](https://github.com/Edo771977/atomic-agent/pull/7)).
- **Briefs.** Worker briefs put the task first and size tasks for local models ([#8](https://github.com/Edo771977/atomic-agent/pull/8)).
- **The orchestrator as a target.** It can take a task itself, and a replan can split a failed task ([#9](https://github.com/Edo771977/atomic-agent/pull/9)).
- **Runtime-written changes and replies.** The runtime writes the changed lines, replies are compact while tasks are green, and a syntax pass runs before delegation ([#10](https://github.com/Edo771977/atomic-agent/pull/10)).
- **Verified delivery.** Only green tasks merge under isolation ([#11](https://github.com/Edo771977/atomic-agent/pull/11)). Verified candidate delivery has rollback, artifact evidence and measured routing ([#16](https://github.com/Edo771977/atomic-agent/pull/16), [#17](https://github.com/Edo771977/atomic-agent/pull/17), [#22](https://github.com/Edo771977/atomic-agent/pull/22), [#25](https://github.com/Edo771977/atomic-agent/pull/25)). Its recovery command is `atomic-agent fusion recover`.

## Linear webhook admission

W22.1 / upstream #1840 is partial: a pure bounded signature/identity/replay verifier and untrusted-text framing are imported, with three separate source cherry-picks. The channel stays unregistered: no listener, credential reader, comment approvals, session dispatcher or automatic publication. Runtime activation and the Linear follow-ups remain held behind explicit integration gates. [Scope and provenance](../reviews/w221-linear-admission.md).

## Turn-only workspace write grants

The #1756 second slice supplies host-only workspace write grants bound to one runtime turn, with synchronous revocation and stale-decision checks at dispatch. No worker/child inheritance, persistent grant, frontend payload or persona consumer is added. [Approval contract](../../src/approval/README.md).

## WhatsApp channel

The B5b WhatsApp Web channel (#1672) is deferred: Baileys/protobufjs add install hooks, inbound text is unframed, and auth/QR paths are outside the protected inventories. No dependency or runtime/turn-controller change is imported. [Evidence and reopening tests](../reviews/b5b-whatsapp.md).

## ACP editor protocol

The editor-launched ACP command from upstream #1646 remains deferred in B3. Its full three-commit branch was reviewed: the candidate admits marked tool children and guesses worker approval ownership from the sole busy chat. Upstream also supports persistent allow-always grants from editor replies. The fork exposes no ACP command or listener pending reliable attribution and preservation of its operator confirmation rules. [HTTP review](../../src/http/README.md)

## Local fallback consent

B7a4 defers upstream #1576 local-fallback consent. The candidate persistence owner accepts marked-child answers and the HTTP route adds no independent operator decision. No automatic question or answer file is enabled. [Evidence](../reviews/b7a4-local-last-resort.md).

## Setup and measurement

Setup sharing has a first data-only slice: bounded redaction and manifest validation, without export/import commands or archive IO. MCP entries are disabled and their inherited authority discarded in the projection. [Format and limits](../../src/setup-share/README.md)

W14.1 ([fork #310](https://github.com/Edo771977/Atomic-Agent/pull/310)) imports #1847 as three separate upstream commits (`8359a98b`, `6113b577`, `479e7614`). `/context` itemises prompt sections and MCP servers and suggests on-demand tool loading on small windows. Only token counts, fixed section labels and authorized descriptor namespaces leave the measurement path. Skill/tool text cannot invent a displayed header or server name. Hidden prompt bodies, keys, MCP env/headers/command arguments remain excluded, including from the existing HTTP preview, which retains chat scope and private/hidden-chat visibility. Measurement preserves stable-prefix bytes and the fork’s context/project fields.

W14.1a imports upstream #1935 with `cherry-pick -x`: project instructions now have a token count and a fixed “project instructions” row in /context. Local totals include the bounded block; cloud reports its existing full block and excludes that body from the conversation row so each token appears in one diagnostic row. Identical rendered instructions have the same count in either mode; local retains the 1,500-token cap while cloud sends the complete body. Stable-prefix bytes, structured MCP label authorization and #310 HTTP session visibility are preserved; diagnostics contain counts and fixed labels, never instructions or the project name. [Review corrections and verification](../reviews/w141a-review-followup.md).

- **`atomic-agent setup fusion`.** One step from install to "cloud plans, local executes" ([#13](https://github.com/Edo771977/atomic-agent/pull/13)).
- **`atomic-agent models recommend --role worker`.** Catalog ratings of local models as Fusion workers, and a format check before the first local fan-out ([#14](https://github.com/Edo771977/atomic-agent/pull/14)).
- **`atomic-agent fusion report`.** A per-task outcome log and an end-of-turn receipt with costs and cache hits ([#12](https://github.com/Edo771977/atomic-agent/pull/12), [#31](https://github.com/Edo771977/atomic-agent/pull/31), [#32](https://github.com/Edo771977/atomic-agent/pull/32)).
- **A model server on another computer on the LAN**, without leaking the shared key ([#19](https://github.com/Edo771977/atomic-agent/pull/19)).
- **Windows.**
  - Fixes found in real Windows test runs: native Anthropic provider, verified prices and the local runtime ([#18](https://github.com/Edo771977/atomic-agent/pull/18), [#20](https://github.com/Edo771977/atomic-agent/pull/20), [#21](https://github.com/Edo771977/atomic-agent/pull/21), [#23](https://github.com/Edo771977/atomic-agent/pull/23), [#31](https://github.com/Edo771977/atomic-agent/pull/31), [#36](https://github.com/Edo771977/atomic-agent/pull/36)).
  - A Windows core CI gate.

W5.1b imports upstream #1829 with operator-only disarmed import and standalone explicit consent in shell/verify.run, including indirect CLI verbs and environment resets. Provider executable fields are discarded and stdio MCP is reported disabled. Helpers filter credentials; each trusted subscription CLI receives only its own approved subscription token. Literal local destinations survive without userinfo. Origin restrictions and deferred APIs remain unchanged. [Correction review](../reviews/w51b-review-corrections.md).

The B4c Composio account CLI/TUI import (#1687/#1688) is deferred: connected accounts are readable from a marked child, and account selection changes the stable prompt prefix. Existing ATO-548 configuration and session pins are unchanged. [Review and reopening requirements](../reviews/b4c-composio-accounts.md).

## Headless output schema

The #2001 fourth slice adds per-run token accounting and masks live credentials plus observed protected input aliases in every JSON event, validating structured answers again after masking. No additional inference or grant is created.

The #2001 third slice validates final strict JSON from an inline schema or a bounded canonical project file. Mismatch exits 3 before output-file publication. The fork uses deterministic validation without an extra inference, new generated user messages or approval changes. [CLI contract](../../src/cli/README.md).

## Hermes Python plugins

The upstream #1639 Python-to-MCP bridge remains deferred in B6a. CLI trust strings do not provide the fork's TUI confirmation, content identity or child write protection; changed plugin code executes without renewed trust. No bridge or shim is shipped. [Review and reproducible tests](../reviews/b6a-hermes-bridge.md).

W9.1 keeps upstream #1814 project/profile slash commands deferred: trusting an unrelated skill admits unseen commands, changed bytes remain active, project names override profile names, and linked command roots escape containment. No folder-command loader is shipped. Existing plugin commands remain available. [Evidence and reopening requirements](../reviews/w91-persona-commands.md).

## MCP over HTTP

The HTTP MCP endpoint from upstream #1705 remains deferred in B3. Its transport registry is shared across credentials and idle sessions only expire when another initialize runs. No /mcp routes or permissions are added. Import requires token ownership, bounded admission and timed stream closure, alongside the existing memory scope and skill-confirmation rules. [HTTP review](../../src/http/README.md)

## MCP tool visibility

MCP discovery omits tools explicitly restricted to an app audience, including malformed explicit visibility. The first #1623 slice adds no UI resource fetch, HTML or renderer, and preserves operator filtering and approval classes. [MCP catalog](../../src/mcp/README.md#tool-audience-visibility)

## Crawling a site

W33.3 brings the embedded IPv4 checks from upstream #2022. The fork additionally blocks the entire NAT64 and 6to4 prefixes, and crawl remains static for every caller. Fetch retains its existing public DNS rotation, per-hop pinning for curl and per-step egress checks. [Web tool boundaries](../../src/tools/os/web/README.md).

W33.4 ports upstream #2131. The fork checks reply attachments against the same protected files and read scope as other file readers at dispatch, then uploads from the admitted real path on Telegram and Discord. Channel egress grants and size limits apply at delivery. [Reply attachment boundaries](../../src/tools/README.md).

W39.1 ports upstream #2114. Speaker diarization runs locally on an explicitly selected recording after operator installation and verification of the pinned engine and models. [Diarization and read scope](../../src/tools/audio/README.md#speaker-diarization-ato-2514).

B7b1 imports upstream #1714 gzip sitemaps and start redirects. A start move that changes host requires both the site-name check and the exact validated public DNS address set of the start host. On the current host, public DNS rotation is allowed; every request/retry still rejects an entire answer containing a private address and pins curl to the freshly checked public set. Every URL passes offline, organization policy, project egress and URL-data consent before transport, including robots, sitemap and cached-page reuse. Sitemap admission is capped at 2,000,000 decompressed bytes. Automatic crawl JavaScript rendering remains deferred. [Review](../reviews/b7b1-crawl.md), [review corrections](../reviews/b7b1-review-followup.md).

## Folder constraints for confidential data

- **Per-folder rules.** `projects.constraints` lists the providers and egress classes each folder allows ([#34](https://github.com/Edo771977/atomic-agent/pull/34)). Settings: [settings reference](settings-reference.md).
- **Web URL approvals.** The ATO-1377 port checks data-bearing URLs in the guarded HTTP and web fetch paths, including redirects, and in explicit browser navigation. Literal URL arguments in MCP calls and classified shell commands are also checked. The URL check uses origin-scoped HTTP write approval alongside the browser's domain policy. [November upstream triage](upstream-2026-11-triage.md)
- **Agent proxy.** Upstream ATO-87 remains deferred. Routing through a proxy must preserve the folder's egress decision and the destination IP checks across HTTP transports. [November upstream triage](upstream-2026-11-triage.md)
- **MCP servers and "local" providers.** A stdio MCP server that uses the network needs `mcp:<server>` or `"local": true`. A "local" provider pointed at another machine needs `allowedProviderHosts` ([#63](https://github.com/Edo771977/atomic-agent/pull/63)).
- **The restriction follows the chat.** A chat keeps it when it moves, is retried or is handed off. Read taint is persisted ([#69](https://github.com/Edo771977/atomic-agent/pull/69), [#75](https://github.com/Edo771977/atomic-agent/pull/75)).
- **In the desktop.** A "restricted to: …" chip, the refusal in plain words, and the chat's own folder ([#70](https://github.com/Edo771977/atomic-agent/pull/70)).
- **What it blocks.** In a constrained folder:
  - Fusion runs on the allowed local worker only.
  - A Codex reviewer cannot be used.
  - Memory notes are labelled and kept apart.
  - No phone push is sent.

W5.1a imports upstream #1794 with explicit one-shot credential consent in shell and verify.run. After merging #308, precise credential reasons and import reasons retain their precedence. The final regression-only correction removes the input-reader consent shortcut: producer text and same-command operands must form the protected operation, including program-only origins. q4b stays 40/40 one-shot; seven ordinary commands match main and 82743a193 across 147 decisions. No recognition rule is added. The guard README documents partial coverage by family as defense in depth, with the separate CLI runtime barrier implemented for W5.3. The standalone import/marker-removal fixture excludes #320's import rule. The normalized literal rule does not emulate script flow or add credential consent for opaque input alone. Static quoting, escapes, printf/echo output, heredocs and the documented consumer families are covered. Plain printing and inherited command variables remain data for credential consent; other explicit code consumers retain conservative whole-line co-presence. Direct CLI evaluation and independent calculated-program/origin-marker controls remain in force. requireExplicitDecision is carried independently of the selected reason, including calculated status and reset paths. B1 denies win; the original 7,287-decision corpus and personal comparison both have zero differences from main. Runtime-assembled text and file/network input remain documented limits. No deferred API is enabled; #266 remains open. [Correction review](../reviews/w51a-review-corrections.md).

The B4a import of upstream #1671 is deferred: a marked child can read/delete a saved key and the argv guard is not a non-grantable trust decision. Secret value CLI commands and /api/secrets routes remain unavailable. [Review and reopening requirements](../reviews/b4a-1671.md).

## B7a follow-up hardening

The follow-up to #273/#274/#277 shares guarded export writes, masks presentation-equivalent keys in PDF/HTML/Word, bounds HTTP rendering and refuses tool-child CLI exports. Refusal types use twelve fixed literals and params come only from structured fields. TUI startup markers are managed-only, with the existing 90-second pending/no-process ceiling pinned by a regression. [Review and validation](../reviews/b7a-followup-hardening.md).

The next [export/report follow-up](../reviews/b7a-export-followup2.md) decodes HTML references and checks joined Markdown labels, budgets only included export text, uses effective protected roots, documents replacement permissions/concurrency and advisory CLI marking, tightens TUI path syntax, adds four reviewed report types and skips projection for plain printable ASCII.

The [PR 281 review](../reviews/b7a-281-review.md) bounds redaction parsing, shares instruction-loader protection names across nested/ancestor project paths, caps HTTP exports at 20,000 stored turns and rejects Unicode dash/minus path words. Backslash and `<` retain projection. Linked candidate blocks may be conservatively redacted. External Markdown viewers hiding raw HTML tags/comments can still rejoin a key; this pre-existing presentation limit is explicitly documented, and the built-in HTML/PDF/Word formats keep raw HTML inert.

The [second PR 281 review](../reviews/b7a-281-review2.md) retains inline checks where code-span trimming, forced breaks or adjacent cells can join visible text. Literal fallback closes list context with a fence longer than internal runs. NBSP entity projection is covered; the pre-existing extreme-nesting stack/work limit remains documented. Flat and bounded-list-context million-character controls retain a two-second rendering budget.

The [third PR 281 review](../reviews/b7a-281-review3.md) keeps open HTML block contexts and backtick/tilde fences together through closing or end of transcript before choosing fallback. The same limits apply across turns and after the parser budget is exhausted. Detector projection also covers small invisible/control/XML-filtered forms without known keys, and CRLF is normalized before grouping. All previous controls remain alongside million-character HTML/PDF cases for every modeled context.

The [fifth PR 281 review](../reviews/b7a-281-review5.md) removes quadratic suffix trimming inside open contexts, batches blank PDF drawing without changing pagination, and admits harmless short paragraphs without redundant redaction parsing. Million-blank-line HTML/PDF controls and comparisons against main supplement the previous masking, path and parser guarantees.

The [sixth PR 281 review](../reviews/b7a-281-review6.md) charges harmless and reused syntax lines to the same renderer budget. Exhausted adjacent blocks share literal fallback, keeping million-character emphasis/image fixtures bounded in HTML, Word and PDF. Reference-label projection also preserves structural underscores in detector prefixes, including definitions outside the current block.

## Provider refusal reports

After the existing one retry, two empty native-tools initial answers no longer generate an external error report. Local traces and chat/host events still receive the failure. Single empties, grammar-repair failures and newer transport/grammar/tool failures continue to report under the existing opt-out and privacy gates. [Reporting contract](../../src/error-reporting/README.md)

B7a3 imports upstream #1727 refusal tags, with a stricter closed vocabulary for provider error codes. Structural paths cannot carry user-chosen names; offline, reporting opt-out and incognito suppress delivery as before. [Review](../reviews/b7a3-provider-refusals.md).

W31.3 ports the provider refusal ownership tag from upstream #1839. Classifying an account refusal requires a known cloud endpoint and matching HTTP evidence. [Error reporting](../../src/error-reporting/README.md).

W31.5d ports upstream #1989. Confirmed cloud account refusals skip turn reporting. The chat can explain a model capability error independently of that decision. [Reporting rules](../../src/error-reporting/README.md).

## Docker self-host

W41.1 (upstream #1640, candidate awaiting independent review) imports both source commits separately with `cherry-pick -x`. The template keeps the owner credential in the existing protected `/data/serve-api.key` and passes only its path to the unchanged CLI. Compose has no owner environment/dotenv input, publishes only host loopback and keeps dedicated data/work volumes. The image uses a verified Node digest, signed Debian snapshot and lockfile install with lifecycle scripts disabled. The health check skips the model probe. The dedicated real-image gate checks UID/tools/authentication, SQLite persistence, signal/reaping, offline operation and filtered context. No Docker socket or personal state is mounted; #235/#266 remain unresolved boundaries. [Usage](self-host.md); [source mapping and proof](../reviews/w411-docker-self-host.md).

## Security and reliability

Logbook observations are protected with the sign-in state directories. A read-only day reader requires private host scope, enabled memory and verified owner permissions, with canonical descriptor checks and byte/record caps; it returns masked untrusted frames. Capture, writes, cloud query and CLI activation remain unavailable. [Logbook contract](../../src/logbook/README.md)

HTTP SSE streams send response headers immediately, including when no event is pending. Authorization is still checked before every data write; this does not enable MCP elicitation. [HTTP contract](../../src/http/README.md)

Setup-sharing helpers fail closed on unknown section fields, private URL suffixes, credential operands and malformed inventories before any export is wired. Normalized provider preset paths, MCP /mcp and /sse, and disabled/enabled tool lists survive redaction; free-map secret names, combined password flags, inline command arguments and personal cwd do not. MCP audience diagnostics contain only the tool name and a fixed malformed-metadata reason. [Setup contract](../../src/setup-share/README.md)

The #1673 recipe base adds only local `recipe check|link` inspection utilities. It neither opens a handler/chat nor executes text, changes settings or grants trust. Agent tool children use supplied stdin/text links; arbitrary file inputs remain operator-only because this CLI has no inherited read-scope/input capability. #351 attestation remains before dispatch. Real file reads are descriptor-checked and capped at 32 KiB plus one overflow byte; stdin also has a ten-second completion bound. `scanId` is a content identifier, never approval. [Review](../reviews/recipes-1673-base.md).

W8.2 and W8.3 extend local recipe inspection to recognize additional host, installer and pipe patterns. The same rules also inspect defaults in the rendered prompt. Runtime permission checks and the bounded CLI reader retain their existing behavior. [Sources and verification](../reviews/w82-w83-recipe-check.md).

W33.2 ports the four credential-inventory changes in upstream #1925. The shared read guard covers the serve owner key in the state directory, named and launch token digests, and MCP OAuth entries. Code search, rewrite previews, code maps and grep check their effective root, including the working directory when omitted. Padded path operands are checked under both spellings in the fork's worker and session read scopes. [State credential inventory](../../src/http/README.md#named-http-tokens).

W33.1 imports upstream #1917 (`c77b0e983`) with `cherry-pick -x`. Its shared Git operand guard replaces the fork's scattered checks and covers all fifteen tools before probes or approval. Paths always follow `--`; bare dash-prefixed paths are refused consistently (use `./-x`). Original values with leading whitespace plus a dash, Unicode dash lookalikes, NUL/LF/CR, and dash-prefixed messages or identity values are also refused, without echoing secrets. Multiline commit messages remain supported as values of `-m`; NUL and leading dashes are refused. Direct and configured/rewritten `ext::`, `fd::` and all `file:` URLs are refused; ordinary local clone paths retain dispatch read scope. Legitimate revision expressions remain supported. Existing read/input protection, remote consent, organization policy, B1/egress and mutation approvals stay independent. [Git contract and tests](../../src/tools/os/git/README.md). Review corrections validate every push/fetch/pull URL, force standard pack-program command options and a protocol environment per invocation, and confine explicit and configured local fetch/pull sources. Fetch/pull validate before approval; all network operations share the invocation barrier, refuse vcs/groups, and check physical local sources and gitfile targets at dispatch. Individual metadata/object files and nested local alternates are inspected for links outside scope; Dirent-based scanning and an operation-local snapshot cover up to 200000 bulk entries, with one read-scope decision for incomplete inspection (none for unrestricted reads), and mandatory alternate validation. Push previews also hide URL userinfo while preserving scp usernames. Arbitrary helper syntax and leading `+` push branches are refused; legitimate multiline commit messages are preserved.

W8.1 imports upstream #1804 local learning-source provenance, retaining the fork's unconditional draft mode, project scope, incognito exclusions, content fingerprint and one-use TUI confirmation from #201. Review prompts use the shared secret detector with runtime-known credentials; proposals containing them are refused before draft persistence and again at activation. Dispatch taint and B1 remain independent. [Review](../reviews/w81-learning-sources.md).

W3.2 imports the test-only #1778/#1913 chains, keeping one download fix, the fork's pinned rail dates and all behavioral assertions. Voting bulk setup uses one transaction. Verify retries only EADDRINUSE, at most twice, and checks workspace bytes and copy cleanup on every attempt; other failures return immediately. No production code, quarantine or CI exclusions change. [Verification](../reviews/w32-test-races.md).

Organization policy (upstream #1686 / ATO-587) is imported in [fork PR #246](https://github.com/Edo771977/Atomic-Agent/pull/246) with additional fork boundaries. Invalid local files and unknown keys refuse startup; evaluator failures refuse calls. User policy, cache and the administrator's system file share the configuration/serve-key protections. Within the supported launcher flow, tool children may start without policy and intersect their own context with pinned parent local/system files and validated caches; operator policy commands remain reserved. Loaded file snapshots are identified without their contents; a child refuses if inherited bytes are missing, hidden or changed and retains stricter intermediate contexts. A fresh remote policy that cannot be cached now refuses parent startup so children cannot inherit an older, weaker snapshot; this tightens upstream's cache-write exception. Download failures retain the documented availability/cache fallback. Recursive readers, diff and structural search filter protected policy paths. Patch/Git approval metadata does not substitute for actual mutation targets. Move/trash inspect real descendants within entry/depth bounds and conservatively hold incomplete trees. Browser actions without navigation retain their ordinary profile approvals; HTTP redirects enforce both policy ask and deny. URL-data approvals remain independent for shell and resolved Git URLs. Shell analysis scopes dynamic arguments to known programs and treats opaque code/unknown client destinations conservatively. Organization Node stdin follows each command's parsed pipeline/redirection input, including nested shells and groups; output pipes and quoted metacharacters do not imply input. Known Node booleans and their negations retain file-script boundaries; unknown flags with real stdin remain conservative. Descriptor provenance tracks persistent exec redirections, multiline pipelines and owning command/process substitutions; literal syntax words do not close frames, unresolved syntax holds the call, and proven /dev/null input stays empty. Node 25 help supplies the organization option arity. Existing approval levels, folder egress, offline/privacy modes, sandbox, learned-skill confirmation, HTTP roles and private-chat visibility remain independent restrictions. See [organization policy](../../src/policy/README.md) for child/MCP administration, serialized URL semantics, read-only ask limitations, hard-link limits and direct skill-file access.

B7b2 imports upstream #1724. The complete registered name is resolved before claim checks, progress splitting, approval trim and dispatch. Nonexact forms must be unambiguous. MCP names first require one registered server with explicit boundaries and exact spelling except for case; normalization is confined to that server's raw-tool segments, preserving dots. Short/flattened MCP names and letter typos stay unknown. The resolved identity still passes B1, approval, read/input protection, cancellation and the turn filter. Stable prompt/catalog bytes are not rewritten. [Review](../reviews/b7b2-tool-names.md), [review corrections](../reviews/b7b2-review-followup.md).

Child process environment filtering depends on the launcher. The shell builder normally filters provider credentials and supports explicit `tools.shell.envPassthrough`. A command job given a prepared environment uses that environment with the serve key removed. Browser launches using the tool-child marker also remove the serve key while retaining other inherited variables. Coverage and compatibility for a common provider-credential filter are tracked in the [triage](upstream-2026-11-triage.md).

- **Dispatch-time bypasses closed.** The shell guard, approvals, read scope and memory ([#2](https://github.com/Edo771977/atomic-agent/pull/2)).
- **Spend and lifecycle.**
  - Spend caps use the billed cost.
  - Fixes to cancellation, the sidecar and the task-retry lifecycle ([#3](https://github.com/Edo771977/atomic-agent/pull/3)).
- **Streaming.**
  - CRLF SSE streams.
  - Keep-alive versus stream reopen.
  - The fallback cooldown.
  - Unreported thinking tokens.

  See [#4](https://github.com/Edo771977/atomic-agent/pull/4).
- **Inference reliability.** External llama servers that refuse GBNF can be retried without it before any output is streamed. Fusion rejects a worker completion served without the required grammar before dispatch, even when its format probe was skipped or cached. Such completions provide no format proof. An empty native-tool answer has an abortable delay before the re-ask. Local native-tool requests reserve space for schemas independently of the cached tool catalog and share the remaining prompt budget with project context and memory.
- **Persistence.**
  - The `.env` round-trip.
  - Full forget.
  - Safe retention.
  - Atomic and durable writes.

  See [#5](https://github.com/Edo771977/atomic-agent/pull/5).
- **The sandbox keeps git's `GIT_CONFIG_*` set intact** ([#1](https://github.com/Edo771977/atomic-agent/pull/1)).
- **Desktop.**
  - The agent's bearer token travels in the environment, not on the command line.
  - Settings writes use compare-and-swap, so two windows do not overwrite each other.
  - A project decision stays "Sending…" until the agent answers.

  See [#76](https://github.com/Edo771977/atomic-agent/pull/76).

Mentions use one runtime expansion after taint reset and under the owned turn. Files/ranges/folders use fresh canonical read scope and protected inventories; Git and URLs use the existing decorated dispatch and reject truncated captures. TUI has no raw reader fallback, and source blocks cannot widen read roots or ground personal names. [Mention contract](../../src/mentions/README.md)

## PowerPoint slide layouts

W18.1 ports both upstream #1807 commits separately with `cherry-pick -x`: seven slide layouts, automatic selection and overflow to notes. The fork preserves approved destinations, declared inputs, image read scope/taint and restore behavior, and rejects oversized post-layout notes, aggregate text/images and expanded ZIP parts instead of truncating content. Cancellation prevents publication. Adjacent exclusive temporary files still publish with rename, without requiring hard links; the existing final filesystem race window and Windows ACL limits remain explicit. W18.1 is merged in #364, followed by W18.1a in #384 and W18.1b in #392; W18.1c is proposed separately below. [Source mapping, failing controls and limits](../reviews/w181-slide-layouts.md).

W18.1a ports #1976 separately with `cherry-pick -x` and is merged in #384 (`b30429a07`). Office file cards require a completed builtin publication and a request-owned receipt, bound to the real chat birth, turn and call generation. Only that opted-in SSE stream may consume it, once, after fresh auth/visibility/egress checks. Paths are bounded and masked before transmission; paths changed by masking are omitted. No file read, grant, new route or event-bus broadcast is added. Source summaries, args and serializable MCP results cannot attest publication. [Source mapping and proof](../reviews/w181a-office-file-frames.md).

W18.1b ports #2070 with a separate `cherry-pick -x` and adaptation, merged in #392 (`ea9fdf9cd`). Actual PPTX layout previews use #384's explicit request/call scope, remain private until write approval, and reach only the owning opt-in HTTP stream after fresh authorization/birth/egress checks. Whole strings are masked before character/UTF-8 clipping, with cumulative count/byte limits. No global emitter, public-event authority, provider field, file read or grant is added. Cancel/revoke/close and backpressure discard previews; a preview does not attest publication. Writer/input/read/taint/restore and usage accounting remain intact. Independent review, nine PR checks, nine post-merge Test jobs and Audit passed. [Source mapping, failing controls and bounds](../reviews/w181b-slide-progress.md).

W18.1c ports all three #2071 source commits separately with `cherry-pick -x`: estimated text fit and section/comparison/timeline/table layouts, automatic or named through four additional values of the existing PPTX tool. Parser, schema and descriptor agree; no tool ID, Canvas/bridge or UI feature is added. Comparison sides fit independently and private previews retain both headings. Table captions are measured at the actual inherited 24 pt font; overflow remains intact in notes within the existing budgets. Writer approval, destination/input/read/taint/restore/cancel protections and completed-publication receipts remain unchanged, as do the immutable historical catalogs and goldens. Current-catalog tests cover the expected static delta, stable prefix across turns, wire schemas and array-root grammar. Font fitting is an estimate across viewers; native presentation-app visual verification is not claimed. Independent review and coordinated merge are pending. [Source mapping, RED controls and limits](../reviews/w181c-text-fit.md).

## Chat document export

B7a2 imports upstream #1715 PDF export. The TUI requires an explicit --confirm-incognito for each incognito export and --force before overwriting. The CLI and HTTP refuse incognito. All content and generated filenames mask runtime-known configuration credentials. The PDF writer uses no network or active content and adds no dependencies. [Review](../reviews/b7a2-chat-pdf.md).

## Still open

- [#33](https://github.com/Edo771977/atomic-agent/issues/33): multi-model team and an approvable assignment plan.
- [#35](https://github.com/Edo771977/atomic-agent/issues/35): the Windows test run (install, Fusion costs, folder constraints, approvals, project quality).
- [#47](https://github.com/Edo771977/atomic-agent/issues/47): the desktop line and its project card.
- [#80](https://github.com/Edo771977/atomic-agent/issues/80): the Windows acceptance checks for the rollback and milestone fixes.

## Phone calls

The B5c Twilio client (#1704) is deferred: it lacks mandatory per-call approval, offline and child credential refusal; encoded Basic authorization can escape through errors. Upstream provides no incoming-call or signature-verification slice in this commit. [Evidence and reopening tests](../reviews/b5c-twilio.md).

## OS sandbox for commands

Cache mount proofs for #1827 audit the already restricted policy and name missing Linux/Bubblewrap or macOS/Seatbelt evidence as skips. Ordinary project/temp writes retain positive controls, including native Windows junction/8.3 paths. No new mount grant, MCP sandbox or runner cleanup is introduced. [Sandbox contract](../../src/sandbox/README.md).

W6.2a partially imports #1827: workspace policy construction refuses home, its ancestors and filesystem roots after canonicalization, including native Windows junctions, mixed case and 8.3 spellings. Ordinary project folders remain accepted. Cache, mount, runner and verify follow-ups remain separate; MCP stays excluded by #475.

W6.2b partially imports #1827 after W6.2a: known package cache variables, including Maven repository options and case variants, point into a distinct per-command temporary root. Shared home caches receive no writable grant. Real shell-child and Git launch checks preserve sandbox-off behavior. Native mount evidence, runner/verify changes and reusable cache stores remain pending; MCP remains excluded.

The fork adapts upstream ATO-469 and ATO-472 with a private Linux PID namespace, protected state paths and explicit one-time shell network consent. Verification commands share the wrapper. See the [activation guide](os-sandbox.md) for supported systems and limits.

La terza revisione B1 della policy (#246) ripristina il parser delle regole personali di main e separa la classificazione prudente dell'organizzazione. Le opzioni degli interpreti terminano allo script/modulo o `--`; stdin e descrittori conservano il rifiuto prudente. Le operazioni senza file policy esistenti mantengono la parità del fork, mentre Git add/commit e pull valutano piani effettivi. Gli ask organizzativi valgono anche sui comandi sicuri. Metadati dei figli e hash sono un contratto applicativo: il file di sistema richiede autorità OS; aggiornamenti anche equivalenti di file/cache richiedono il riavvio del padre. Per limiti linguistici, script su file, hard link e sandbox/egress vedere la [guida policy](../../src/policy/README.md).

La quarta revisione B1 preserva la prudenza delle regole personali di main per opzioni di interprete ignote. La localizzazione effettiva di stdin oltre flag con valori e il rifiuto di descrittori estranei a verify restano un irrigidimento intenzionale anche senza policy. Make ordinario, inclusione POSIX, flag operativi Node e DSL sed/awk evitano falsi positivi; stream normalizzati, shell ampliate/BusyBox e selettori esterni restano prudenti. I metadati child sono indicativi, con controlli best-effort sui reset visibili, e richiedono isolamento OS per codice arbitrario. I limiti delle famiglie meno comuni sono nella [guida policy](../../src/policy/README.md#less-common-families-and-follow-up) e nel [seguito #266](https://github.com/Edo771977/Atomic-Agent/issues/266).

La quinta revisione B1 completa make eval/file-stream, distingue flag operativi e codice Node e risolve gli stream relativi dalla cwd di ogni chiamata fino ai consumatori verify/read-scope/egress. I reset visibili sono rifiutati quando rimuovono metadati presenti nel padre. L’inventario Git ora distingue i selettori davvero coperti dai programmi/configurazioni non analizzati; indirizzi/opzioni sed e alias dinamici di stdin restano limiti documentati nel seguito #266. La guida e i test elencano gli irrigidimenti personali intenzionali senza policy.
Stdio MCP sandboxing from upstream #1630 remains deferred in B6b: the client requests unrestricted network even without consent and while offline. An enabled port needs host grants enforced on the server process, folder egress and protected-path inventories. Existing MCP stdio stays outside this command wrapper. macOS already has a Seatbelt command backend with host loopback retained; Windows has no backend. No production behavior changes. [Review and reproducible tests](../reviews/b6b-mcp-sandbox.md).

La sesta revisione B1 usa selettori espliciti per il codice Node, compreso NODE_OPTIONS, e mantiene ordinari i flag lunghi operativi. Make legge gruppi corti e abbreviazioni GNU univoche; /dev/null e uno script vuoto per Make e shell. Il reset che rimuove i metadati registrati da una policy locale caricata e intenzionalmente rifiutato, con indicazioni per conservare le variabili ereditate. La guida esplicita limiti sed e differenze personali stdin.

La settima revisione B1 normalizza solo i nomi delle opzioni Node nella policy organizzativa e distingue valori separati, reporter data: e stdin ambiguo, anche tramite NODE_OPTIONS e verify. Il parser personale mantiene le proprie tabelle. I glob letterali in --allow-fs-* vanno quotati per conservare la prudenza del lexer condiviso. Make, reset dell'ambiente e /dev/null mantengono i contratti verificati.

## C1 worker sessions

C1a imports upstream #1722 (`69dc95c37`) with `cherry-pick -x`. Depth is added without dropping the fork's original operator request or provider/egress/host policy stamp. Only depth becomes required on a read stamp. [Review](../reviews/c1a-worker-depth.md).

C1b imports #1728 (`d08f26746`, `87de14b16`, `34fa9b554`) with cherry-pick -x. The shared runner retains request-budget ownership, original project rules, trust directory, declared-input, taint and verification hooks. Subagent origins skip usage analytics, suggestions and experience formation. Local model overrides still require a real worker stamp and a known configured model.

C1c imports #1731 (`53d1c7a73`, `8acf38c32`, `45c916771`) with cherry-pick -x: settings profile parsing, comma-separated tool lists, diagnostics and preservation of skipped disk entries. Existing Fusion team/reasoning compatibility and config protections are retained.

C1d imports #1732 (`f60f1141c`, `77fceafae`) with cherry-pick -x. Profiles are reread from config.json on every load. Rejected tool selections and file parsing failures reserve the normalized profile basename against all lower-priority copies, including installed plugin copies. fusion.delegate fails with unknown-profile before creating workers. Only rejections for requested profiles enter its output, with source-relative labels; unrelated diagnostics and shadowing stay in the operator log. Explicit empty lists in settings, files and plugins are rejected, never inherited as all tools; only an absent tools field inherits the worker ceiling. Built-ins alone omit unregistered optional tools and keep the worker ceiling; a disabled browser does not remove research. Stable-prefix bytes stay unchanged with the real catalog and loaded profile. [Fourth review corrections](../reviews/c1-review4-corrections.md).

C1e keeps upstream #1733 deferred after auditing all 15 specified commits: an unpriced cloud worker escapes a hard spend ceiling, and the bounded ledger evicts active turn child counts. No subagent.run execution, hook alias or grammar surface is enabled. [Reproduction and reopening requirements](../reviews/c1e-subagent-run.md).

PR #351 review corrections: incomplete ancestry or unavailable Windows job proof refuses with exit 77; discovery examines all records. Bootstrap argv/environment travels only over an authenticated memory channel, independently of stdin. Imports remain operator-only after consent. POSIX group/session members keep attestation live; macOS excludes its exact ps observer and retains the documented setsid/double-fork limit. Merged #307/#320 textual rules are preserved, with explicit-flag consent transfer. [Runtime contract](../../src/cli/docs/tool-runtime-boundary.md).

The Windows runner uses creation-time job assignment to close the user-mode create/assign cancellation window. A native regression cancels twelve inert bootstraps and checks that their pipes close; older Windows versions without JOB_LIST support refuse launch.

Windows bootstrap pipe, JSON and record ACL setup uses direct CLR constructors without Utility cmdlet autoload. Tests disable autoload and retain one-use authentication, Unicode data, independent stdin and exact owner permissions. Native job bindings remain in memory, without an external compiler, DLL cache or shared broker.

The Windows attestation reader uses the same Win32_Process provider through System.Management, preserving parent PID and DMTF/UTC creation identity without CIM/Utility cmdlet discovery. Empty, failed or timed-out snapshots remain indeterminate and refuse the command; the probe ceiling remains 15 seconds.
W14.1b ([fork #361](https://github.com/Edo771977/Atomic-Agent/pull/361)) imports upstream #1994 as two separate `-x` commits, plus INT `a0f223e45` shared with W2.5. The context readout and HTTP preview carry one finite, nonnegative reply reserve from the actual local/cloud budget, including zero; older or invalid snapshots use the existing fallback. Cloud pressure, project/body counts, session visibility and stable-prefix bytes keep their fork behavior. No #1992 packer is imported.

W14.1c ([fork #371](https://github.com/Edo771977/Atomic-Agent/pull/371)) imports upstream #2013 with two separate cherry-picks after the W14.1b reserve readout. `/context detail` and `d` expand per-tool token costs, including native schemas; short panes fold the remaining tools. The fork additionally authorizes full tool names against structured descriptors, preserves fixed section labels, local role-based schema reserves, zero cost for empty schemas, cloud/project counts and stable-prefix bytes. Tests use sentinels in skills, tool summaries, wire schemas and disabled MCP env/header/argv configuration. The HTTP projection retains its existing chat scope and visibility checks. W2.5's packer is not imported. The independent review found and corrected grapheme truncation in the new tool rows using the already-locked string-width 8.3.0. [Provenance and verification](../reviews/w141c-context-tool-detail.md).

The #1756 wave 1 matrix audits the existing approval ladder, deny, taint, fan-out lifetime and worker policy at all five levels. The matrix passes on main; no production fix or new grant is introduced. Quiet fan-out and refusal/retry behavior remain separate follow-ups.

## Fusion measurements (W40.2)

W40.2a imports upstream #1602 (`4d2d61d98b`, `67d7320ae`) with one `cherry-pick -x` per source. Observed throughput appears in the delegate result, grouped by configured provider/model, observed completion identity and timing basis, with distinct safe labels. Incomplete task samples are omitted, request-wall time is monotonic and ends at the internal successful-transport boundary before synchronous local accounting/history, safe-integer counters and unrounded positive rates retain numeric validity, and the journal preserves safe provider provenance while stripping orphan metadata. The Windows gate executes the throughput test file as critical. Automatic model defaults echoed by an adapter are excluded before observation hashing, with usage unchanged. New journal provenance requires both provider and identity; legacy rows without both remain compatible. Server decode and request wall time (including prefill) remain distinct; ambiguous switches/escalations are omitted, and late completions cannot update another turn. Estimates, stable-prefix bytes, provider/member selection, worker dispatch, receipts, reviewers and spending rules retain their existing behavior. The optional numeric measurement extends the fork's bounded `outcome-journal.ts`, without adding usage/settlement records or incognito writes. Main's existing timing/token counters are preserved. [Source mapping and test-first evidence](../reviews/w402a-fusion-speed.md). W40.2b prepares upstream #1636 (`446f859b3`, one `-x` source) after #367 merged: result-only advisory forecasts use each configured member/model's price, preserve reported/usage-based actual amounts, state unknown explicitly, and exclude carried results. The fixed approximate token/cache model prices long-context thresholds per hypothetical request. Admission, provider selection, settlement and the turn ledger remain unchanged. [Source mapping and test-first receipt](../reviews/w402b-fusion-cost.md). W40.2c imports upstream #1637 after #414. The report measures observed attempt work across retries and splits and omits local idle estimates when placement or capacity is uncertain. [Source mapping and fork timing semantics](../reviews/w402c-fusion-critical-path.md). C1e remains deferred and W27.1 owns usage history independently.

W34.2 adds per-role model pins and the `/runmode roles` and `/runmode role` commands after W40.2c. A tool-protocol trip belongs to the provider and model that produced it. Authentication, missing CLI and credit refusals still apply to the provider. Configured team membership and the parent's permitted models continue to govern dispatch. [W34.2 sources and tests](../reviews/w342-fusion-role-models.md).

Fusion W34.1 records bounded write/edit observations across workers, split children and judge retries. The local report uses project-relative paths and omits the list for private runs. A resumed row can recover counts for the same session birth and project. Only files actually applied by a workspace merge contribute to that workspace’s report. Candidate acceptance and publication have separate receipts. [Port coverage and verification](../reviews/w341-fusion-file-observations.md).

I comandi personali W9.1 richiedono la conferma individuale di un messaggio già composto nella TUI. Il profilo ha priorità sul progetto. [Uso e limiti](../../src/plugins/docs/user-commands.md).

The provider wizard and both live chat pickers hide speech, transcription and guard entries returned by compatible discovery endpoints. Manually entered and configured choices remain available. [Provider UI](../../src/tui/providers/README.md)

W28.3a adds read-only temperature guidance to the local model detail screen. [Catalog recommendations](../../src/local-llm/catalog/README.md)
Product analytics events carry the normalized desktop, terminal UI or CLI surface even when install dimensions are unavailable. [Analytics and opt-out](../../src/analytics/README.md)

The Fusion-only #1819 proposal refuses recursive delegation from trusted live-session worker metadata even when the caller uses an ordinary session id. A worker-prefixed id refuses conservatively even without a valid stamp; an ordinary id requires a valid worker stamp. The chat’s preferred-worker selection under the same metadata key is not worker identity. This stricter check does not change persistence classification, worker policy, ownership, budgets or consent. The subagent.run portion remains deferred with C1e.
W15.4a partially proposes upstream #1930 for `launch --print-env`: Windows defaults to literal PowerShell syntax; `--shell posix` or `--shell powershell` selects explicitly. Opaque known credentials are masked before quoting, including inside argv and JSON values. Previews still resolve no owner key, issue no launch token and start no process; marked children remain refused. Command Prompt formatting is deferred pending expansion-safe validation. The share/pair output changes remain deferred with W13.1/W13.2; no remote-device API is enabled.

W15.4b proposes upstream #1962 after the launch preview slice: bare `launch` lists the supported coding CLIs and their installed state. A terminal asks for a number or name; without a TTY, missing agent name and the list go to stderr with exit 2. Cancellation, invalid choices and missing binaries start nothing and resolve no credential. The fork refuses marked children before the picker and keeps its existing dedicated token, server identity, environment and revocation path. The default-port help change is deferred because the fork permits configured server ports; the existing actual reused-server address is retained.
W19.1 proposes upstream #1769: the local root-array grammar can emit existing shell job forms `wait`, `kill` and `jobs` without inventing `cmd`. Parsing, native schemas, session ownership and dispatch stay on the existing fork contracts. The fork retains its tighter 17 KiB grammar sanity check and both relative F49 growth bounds; no runtime or dispatch ceiling is raised. The whole grammar and job ownership/classifier suites are classified in the Windows core gate.
W8.1a proposes the remaining #1972 GitHub list framing: PR and issue titles, branches, labels and logins pass through the registry’s nonce frame and outside-content callback. The fork already links worker and parent taint live with `followTaint`; that stronger existing timing is retained instead of adding upstream’s completion-only relay. Local reads stay classified as local, the link is removed with worker grants, and subagent.run remains unavailable.
W5.1c proposes upstream #1939: Atomic Agent imports disable every MCP entry, including remote HTTP/SSE, and discard imported approval, trust and trustedReadOnlyTools choices. The fork also discards the local-only egress assertion, so enabling an imported entry does not silently inherit it. Commands/endpoints remain for operator review; the report explains the disabled state. The existing operator-only import boundary remains.

W15.4b launch trusts absolute PATH entries and discards empty, dot and relative entries. Picker, named launch and child environments share the absolute-directory rule, without cwd, ownership, mode or ACL restrictions. The final child PATH is filtered even after plan overrides and stays explicitly empty when nothing survives. Launch and preview preserve the path and name found in PATH instead of dereferencing shims with realpath. An absolute entry can be writable by others; this is a known limit of the operator-selected PATH trust rule. See [CLI launch](../../src/cli/README.md).

LSP confidentiality: Linux TypeScript servers with a resolved real script now use a read-only chosen root plus exact resolved server/TypeScript/Node/shared-library paths, without general toolchain parent mounts or an open-read fallback. Sibling and hoisted user packages remain unavailable; missing dependency diagnostics explain how to use a self-contained project. Python retains main's interpreter/import behavior: its diagnostic client has no OS read boundary and its isolated tool uses the general Linux sandbox. The legacy TypeScript server on other platforms still has the sibling-type confidentiality limitation, so keep tools.lsp.enabled off there when this boundary is required. An authorized server can still invent arbitrary result prose; URI filtering is not type-provenance verification. See the [current LSP boundary](../../src/tools/os/fs/lsp/README.md#remaining-server-read-boundary-night-13). No backend or consent is enabled by default.

TypeScript server-manager shims are resolved as metadata to a real Node script. ATOMIC_AGENT_LSP_TYPESCRIPT_SCRIPT selects it explicitly. If unresolved, after-edit diagnostics preserve main's unsandboxed behavior with a one-time warning; that exception does not provide sibling-read confidentiality. The model-callable os.code.lsp still refuses and names the option; it has no unsandboxed fallback. The existing custom-TMPDIR sandbox limitation is documented in the LSP guide.
