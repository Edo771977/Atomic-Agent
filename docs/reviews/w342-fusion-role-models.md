# W34.2 Fusion role model pins

Status: current
Owner: src/tools/fusion/

Upstream #1949 adds per-role model pins and isolates a model's failure breaker when two roles share a provider. The fork base is `d585ad4e4330a9db4d2899112b16533e60ec8382`, after #414 and #417.

| Source | Fork cherry-pick | Scope |
| --- | --- | --- |
| 53b4676a7ce7ab5d4c979ef0310e15f43fd383a4 | d2d5bd1884d82a67b5711a00f63f5030cc3f64c7 | Configuration, resolution, prompt facts, TUI and per-model routing |
| aa15be915483d54a7bda0e15190c7f142b576049 | 1cbfb06dbd8b226fdad4cb1056b18b8fc43fb45b | Per-model failure breaker |

The two source commits cover 29 distinct files. Source merge `b8209eb327778772f3362e1e7faaef88f088a838` is separate from the source commits. Six source test files were staged first in `a934fac32`. On the base, eleven assertions failed and two suites could not collect the missing modules. A serialized call reproduced the broken model stopping a healthy model on the same entry before the second pick. A second call in the same turn exposed the retained provider-wide tool-protocol trip. Repinning a role on a newer, set-aside provider also reproduced the old model silently following the role to its new provider.

The model pin uses the fork's `pinModel` interface. A team admits its configured worker members, including the default fallback for a role outside the team. Local llama-server entries serve their loaded model. A pinned judge takes precedence over the review role. The forecast, observed throughput and path timing use the existing Fusion result and accounting paths. The remembered tool-protocol failure identifies the model as well as the provider. Account and installation refusals keep their provider scope, and repeated failures still count distinct delegation rounds.

This port exercises synthetic local fixtures. It does not activate C1e, change the Codex subscription adapter or import Fusion #1759, #1866 or #1918.
