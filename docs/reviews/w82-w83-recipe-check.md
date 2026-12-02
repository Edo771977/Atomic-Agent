# W8.2 and W8.3 local recipe inspection

Status: current
Owner: src/recipes/

Base commit `511b8a09a77cfac3da064979c4b374ab179db3ff` includes the [bounded recipe inspection CLI](recipes-1673-base.md). The first two commits come from upstream #1810 and the next three from #1919. Each pick records its upstream source with `-x`.

| Upstream source | Fork pick |
| --- | --- |
| `82922036de392448f1c5ac529800533ff8d3c34e` | `a3dca05c6fc6f86a1eeb77dd7393a9beeceae863` |
| `bd085b3fd56c657dc43d49e8ace9da2be2278d9b` | `738a92cad9b1d791f460ac3e16ccf5ec4bdb7683` |
| `56d7c99cd610b164286f7b1694ca241206d029fc` | `aa8b3fa5995f82f0ff3552d0c2ab23f38f5859f3` |
| `e74f3f72b770b0381d6628196dd2f00d68bfe50d` | `861968213a23678da909056db94ccaf01a93d661` |
| `c6882720d22053ca280d68c9fa6b116143ec4b5f` | `72d37829d670623b19397aef381f18eb8d36ec4a` |

## Behavior and boundaries

The advisory checker reads recipe text and rendered defaults. The destination rules recognize additional host and IPv4 spellings, including CIDR suffixes and a bare trailing slash, and ASCII punycode suffixes. Address-like words require surrounding signals for the send and download rules. Ordinary file names, version numbers and local prose are covered by negative examples. These heuristics have both false positives and false negatives.

Real file inspection retains the CLI's 32 KiB limit, descriptor checks and operator scope. No request or command is issued by the checker. The scan identifier describes recipe content and findings. The five picks change neither authorization nor runtime URL checks.

## Verification

The source regression cases were staged on the fork base before applying #1810. Five assertions failed and the bare-host suite could not collect until its module existed. After #1810, the IPv4, CIDR and trailing-slash fixtures still lacked the expected send warning. #1919 supplies those cases. A fork-specific round-trip test verifies that a CIDR destination supplied by a default produces exactly one send warning on the rendered prompt and an identical report before and after link encoding.

The eight targeted recipe and CLI suites passed 134 tests with one worker, including the bounded input and local link cases. Fixtures use text only.
