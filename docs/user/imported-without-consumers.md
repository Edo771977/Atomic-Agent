# Imported APIs without production consumers

Status: current
Owner: docs/user/

Updated on **13 December 2026**. An API or simulated contract alone does not
expose a production feature. This inventory separates the reviewed browser
opt-in from APIs still awaiting a production hook; it enables nothing. Existing model-callable LSP,
app storage and Linux app previews are described in [local opt-ins](local-opt-in-tools.md).

| Imported surface | Existing opt-in / future option | Missing production hook | Approval needed before exposure |
|---|---|---|---|
| Browser scenario store/replay | **Opt-in human TUI consumer**, `browser.scenarios.enabled=true` (default false); [activation and commands](local-opt-in-tools.md#browser-scenarios-in-the-tui) | Model tool and sidecar endpoint remain future work; Linux screen steps are refused by this consumer | Session/content-specific scenario.trust plus every step's existing scope, egress and live browser approval. Passwords/payments retain browser_secret. No recorder. |
| Linux screen read/replay | Adapter enabled:true; replay screenLinux.enabled:true, host-selected target; no global config/model tool | Host window selection and approval presenter, composed into a deliberately reviewed replay consumer | Owner approval of the consumer; explicit one-shot screen_capture for every capture at all levels; no saved grant or input permission. |
| Linux ordinary-button click (#572) | Separate createLinuxScreenControl({enabled:true,...}); default off | A consumer choosing a live process/window and one semantic ordinary button; no runtime, model tool, replay action or UI is wired | Future owner decision on the consumer; fresh one-shot screen_control per action at every level. #579 is a correction proposal, not activation. Text/keys/recorder stay deferred. |
| Windows UIA contract (#1680) | No production reader and no production option; native proof scripts require ATOMIC_AGENT_REQUIRE_WINDOWS_UIA=1 | There is no backend to connect: last attempt did not meet 60/60 and is closed with that limit | A new explicit owner decision would be needed to reopen; any future read must be default off and require per-acquisition consent under the [contract](../plans/windows-screen-read-contract.md). A script variable does not enable a product feature. |
| Logbook settings/day reader | Parsed enabled is data only; createLogbookReader has no frontend or activation switch | A private owning-session read-scope capability and reviewed read-only frontend; capture/query/store writer remain absent | Owner decision plus live memory/scope/taint/secret checks for reads; capture/persona/cloud consumers remain frozen and are not proposed for activation here. |
| Media-text extraction helper | extractMediaText enabled:true; model download additionally needs allowModelDownload:true; no tool | A bounded per-file caller with scope/protected-input, provider/egress and cancellation admission; none is wired | Owner decision for a project-file consumer and explicit model/download consent as applicable; the file index remains excluded by #475 and is not a proposed dependency. |

The host must keep ordinary refusal recovery available through a fresh human
selection/retry. These APIs do not mint persona consent, permanent grants, native
identity, or authority to save observations. The frozen persona broker is absent.
Verification **executed**: static source inspection on this host. UI/desktop proof
is **not executed** for the still-missing consumers. The browser consumer's
commands and explicitly gated native verification are documented in the
[local opt-in guide](local-opt-in-tools.md#browser-scenarios-in-the-tui).
Implementation contracts: [screen](../../src/tools/os/screen/README.md),
[replay](../../src/tools/browser/scenario-replay-screen.md),
[logbook](../../src/logbook/README.md), [OS helpers](../../src/tools/os/README.md).
