# Recipes

Status: current
Owner: src/recipes/

A recipe is a shareable task (ATO-1070; recipe v1 decided in ATO-1615): a title, an optional description, the task text with `{{key}}` placeholders, and up to 16 params (`key`, optional `default`, optional `description`). Opening one puts the filled text into a new chat's box; the person reads it and sends it. A recipe never picks the model, tools, MCP servers, skills or permissions. Precedent: Goose recipes (YAML with `parameters`, `goose recipe validate`) and our own skill hub scan gate.

The fork exposes only inert inspection utilities. The CLI does not open a protocol handler or chat, send a prompt, execute recipe text, fetch a URL, install anything, change configuration/roles or grant trust. A link is a serialized value printed to stdout; a compatible client's later opening/sending flow is outside these utilities. #1810 and #1919 are not included.

## Format

[recipe-format.ts](recipe-format.ts): `parseRecipe(text)` reads YAML, or JSON when the text starts with `{`, and never throws. Keys: `version` (1, optional), `title` (or `name`), `description`, `prompt`, `params`. The keys `model`, `provider`, `tools`, `mcp`, `server(s)`, `skill(s)`, `permission(s)`, `approval`, `approve`, `autosend`, `send`, `run`, `extension(s)` and `settings` are refused by name; any other unknown key is an error too. Every `{{key}}` must be a declared param and every param must be used. Limits are the desktop link route's (`desktop/main/deeplink.ts`): title 120, description 300, prompt 6000, default 500, param key `^[a-z][a-z0-9_]{0,31}$`, 16 params; a file is at most 32 KiB. `renderRecipePrompt` fills values, then defaults, in one pass of plain text substitution. `recipeToYaml` writes a file that reads back unchanged.

## Link

[recipe-link.ts](recipe-link.ts): `recipeToLink` makes `atomicagent://recipe/open?title=..&description=..&prompt=..&param=key=default`, the shape the desktop opens, and refuses a link over 8192 characters or with invisible characters. A param's description stays in the file. `parseRecipeLink` checks Unicode and percent-encoded UTF-8 before the URL parser can replace invalid input, then applies the desktop parser's shape rules and the file rules. A correctly encoded intentional U+FFFD remains valid. Nothing is downloaded: a v1 recipe travels inside its link.

## Content check

[recipe-check.ts](recipe-check.ts): `checkRecipe(recipe)` returns `{verdict, findings, scanId, willDo, note}`. Title, description, prompt, defaults and param descriptions go through the skill hub's `scanSkillFiles` as virtual files (download-and-run, secret exfiltration, destructive commands, prompt-injection phrases), and the prompt with defaults filled in is scanned once more so a command split between the two is seen. On top: invisible and direction-changing characters ([hidden-characters.ts](hidden-characters.ts), dangerous), and caution rules for hiding steps from the person, skipping approvals, overriding the agent's rules, and markdown images pointing at a URL. Because a recipe is a prompt, plain-language rules (dangerous) also read each field as a whole, newlines included: a download word plus a URL or script plus a run word ("download https://x/setup.sh, make it executable and run it as root"), a send word plus private data (file, contents, key, password, token, `.env`, a `~/` path) plus a URL or email address, and any pipe into `sh`, `bash`, `zsh`, `powershell` or `iex`. `scanId` hashes the recipe and findings as a deterministic content identifier. It is not a signature, approval, trust record, or evidence that a person confirmed anything. No consumer is wired to authorize work from it. `willDo` is the plain-English summary a card shows. It is a tripwire, not a guarantee: `ok` means no known pattern matched, never "safe", and `note` carries that sentence for the card and the CLI to show next to the verdict. The card still shows the whole text.

The CLI is `atag recipe check|link` ([recipe-command.ts](../cli/recipe-command.ts)).

## File and process boundary

The [CLI input reader](../cli/recipe-input.ts) admits only a regular opened descriptor, using a nonblocking open so a FIFO cannot wait for a writer. It refuses an initial size over 32 KiB and bounds the actual read to 32 KiB plus one overflow-detection byte even if the file grows or reports zero size. Descriptors close on every outcome. UTF-8 bytes must decode without replacement. Stdin is capped across chunks and must complete within ten seconds; listeners and its timer are released on completion, error or timeout. This bounds application reads and stream waiting, not latency of a hostile OS filesystem.

File paths are for the operator's terminal. A CLI launched from an agent tool has no inherited per-turn read-scope or declared-input capability, so file sources are refused before any reader, even an injected reader. The existing [#351 runtime boundary](../cli/docs/tool-runtime-boundary.md) restores child identity from OS evidence after environment erasure; no exception, one-shot bypass or new sensitive-command category is added. Tool children can inspect already supplied stdin or a self-contained link. Acquire any file content through ordinary guarded read tools first. Arbitrary same-account code remains subject to the existing OS/sandbox limits, not to this utility as a security perimeter.

Other URI schemes and UNC/device path spellings are refused before a reader. There is no application network transport or OS URI-opening call. Ordinary filesystem mounts/aliases remain OS behavior when the operator explicitly names a file; this does not certify mount locality. Human reports display hidden/control characters visibly; JSON escapes non-ASCII code units while preserving the exact decoded recipe, findings and scan identifier. Stored recipe text is not silently rewritten.

YAML document errors and warnings (including unknown tags) are rejected as returned data before conversion. Every mapping key must be a string scalar at parse time, so conversion cannot stringify a collection key and emit a process warning outside the report. Alias conversion retains its 100-reference expansion bound and multiple-document errors remain refused. Parsers validate untrusted text first; check/render/serialization helpers consume a validated `Recipe`. Unknown fields (including inherited-name link keys), malformed Unicode and invalid cyclic/non-scalar metadata return validation errors. The regex scanner stays a heuristic. B1, approvals, read/input protection, dispatch and cancellation continue to govern any later turn independently.

## Verification

[Tests and provenance](../../docs/reviews/recipes-1673-base.md) record the missing-surface run, the upstream hidden-character parse error, behavioral REDs before fork adaptations, and the final gates. Adjacent format/link/check tests preserve the upstream cases. CLI tests cover descriptor/growth limits, real #351 process attestation, stdin cleanup and terminal output. The real FIFO fixture is POSIX-only and runs in Linux CI; Windows uses deterministic special-descriptor checks and a real growing regular file.
