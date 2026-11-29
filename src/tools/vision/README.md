# Vision tool routing

Status: current
Owner: src/tools/vision/

Vision capability is resolved from the serving model/provider, not invented from a model name. The tool uses the configured/pinned provider posture and input validation; preserve image attachment handling and errors across all consumers. A turn on its own model (`ToolContext.model`, ATO-1588) gets that model's provider copy (`ProviderRegistry.modelVariant`, except on llama-server), so the image and the capability check are for the turn's model.

Read [tool instructions](../AGENTS.md), [vision registry](index.ts), [runtime route](../../runtime/vision-route.ts), [profiles](../../llm/model-profile.ts), and the adjacent vision tests before changing route/input/output behavior.

The unary and streaming completion seams report the model of the loaded provider slice, including a turn pin or the model of a fallback link. This same snapshot drives prompt preparation and the subsequent vision capability check; a text-only turn model is refused before opening an image. `src/runtime/vision-real-turn.test.ts` exercises this through `runtime.runTurn` and an HTTP server rather than injecting completion metadata.

Destination locality uses `isLocalServerUrl` for every provider, including `llama-server`: private LAN addresses, wildcard bind addresses and Docker names are local; documentation-only public IPs, lookalike DNS names and public IPv4-mapped IPv6 addresses are remote. Provider kind and legacy local flags do not override that URL classification. Provider/host admission still runs first, and offline remains loopback-only.

The text path does not impose a local-only destination refusal. Vision adds that refusal only for an explicit local choice: provider `modelMode: "local"`, a selected per-model/turn local pin, or a run mode the person configured/selected as local. Step and batch contexts preserve the serving mode source; a legacy deduction and a derived effective local run mode are not explicit choices. Without an explicit local choice or privacy/offline protection, images follow text to the same destination, including public llama-server or compatible endpoints whose mode was merely deduced.

Incognito limits persistence, not transmission. Like text, an image may reach the selected remote provider in an otherwise admitted cloud turn; incognito creates no local image copy. To prevent remote image transmission, use a local-only turn, offline mode or Privacy Shield. These checks also apply in incognito.

A provider override `privacy.shield: "on"` forces protection even when global Shield is disabled or the destination is local/loopback. Text is masked there; registered `vision.describe` calls refuse image bytes before loading, because pixels cannot be masked. This explicit refusal also applies to local forwarding gateways. Auto mode still permits genuine local destinations.

When both Shield and an explicit local choice forbid a public image destination, the refusal names Privacy Shield rather than misreporting only the local posture.

An explicit provider `privacy.shield: "off"` disables Shield for images as it does for text, even when global Shield is enabled. The loaded provider override takes precedence over a later unreloaded configuration value. This permits an otherwise admitted image to the provider's public URL; it does not bypass offline, an explicit local choice, capability, provider/host policy, taint, read scope or budget checks.

The llama-server image adapter masks prompt text and restores replies with a fresh request archive, matching the compatible adapter, including concurrent calls. These adapter-level text protections complement the runtime's pixel refusal; they do not inspect image contents. Auto local destinations retain original prompt text, and explicit `off` retains the text adapter's behavior.

Registered `vision.describe` calls resolve `path` and every `paths` entry to the real filesystem target before read scope. Dispatch preserves taint and organization policy for both the named path and its target; image loading uses the checked target. A link inside the working directory pointing outside therefore requires the usual outside-read approval. This stricter rule is limited to vision; other filesystem tools retain the fork's lexical-or-canonical read-scope behavior (see [tools](../README.md)).

Dispatch seals the file's device/inode identity before guards and approval. Loading checks that identity against the opened descriptor, rechecks the real path and file identity before reading, and reads that descriptor rather than reopening a name. `O_NOFOLLOW` is used where available; descriptor identity and real-path checks also cover Windows and parent-directory replacement. Changes detected before reading refuse without reading bytes; changes during reading discard the result before transmission. Descriptors close on every outcome. Hard links already present at admission are not detected as references to an outside pathname: they are the same inode, and realpath cannot recover another name. Read scope is not inode provenance or protection against another process modifying file contents in place.

Connection defaults are implicit. The v81 configuration migration removes provider modes equal to their inferred default from older files, and imports normalize the same values. An old manual choice identical to that default must be selected again after upgrading. Fresh explicit provider/model choices remain local-only restrictions; inferred local text behavior does not forbid image egress. See [configuration compatibility](../../config/docs/compatibility.md).

A missing image, including one removed after admission, returns `image-file-not-found` with `retryable: false` and a clear file-not-found message. Existing device/pipe aliases whose realpath cannot name their kernel target are reported as not regular files, without opening them. A file that appears after a failed admission stamp remains unadmitted; missing-file reporting does not authorize a new identity.

With `maxImageBytes` set, descriptor reads stop at the limit plus one byte, using chunks of at most 64 KiB. The extra byte establishes oversize and is rejected before transmission. A file growing during reading cannot turn the read into an unbounded `readFile()`; the descriptor, identity and post-read checks still apply. Standalone loader calls without a byte cap retain their uncapped API behavior; registered vision calls always provide the configured cap.

In `meter` mode, spend is checked after a reply rather than reserved in advance. Without pricing or reported cost, an image request is charged zero and the USD cap cannot protect that call. Configure verified model pricing to enable advance spend enforcement on a budget-capable provider. Time limits, image byte/count limits and admission still apply; no minimum image fee is invented.

The fork admits the loaded destination before reading image bytes and again before sending. Remote image requests are refused for local-only turns, offline mode or an active Privacy Shield (image pixels cannot be text-masked). Read scope and read taint still surround the registered tool. The same turn model is forwarded through step and batch contexts; no remote fallback is introduced. Image requests share the owning turn and daily budget, and read existing files into memory without creating image copies, including incognito. See [W12.1 verification](../../../docs/reviews/w121-vision-routing.md).
