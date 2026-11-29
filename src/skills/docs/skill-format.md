# Skills

Status: current
Owner: src/skills/


Skills are locally installed "playbooks": a markdown task description plus optional shell/Node scripts. Atomic Agent ships with a set of starter skills, and can install more by name from the ClawHub registry. The format is inspired by Hermes Agent and OpenCUA Operator: progressive loading (`skill.view`) keeps the prompt KV-cache lean, and scripts execute only with explicit user approval.

## On-disk format

This page describes Atomic's native/local registry. Cloud additionally supports [project skill compatibility and scoped controls](cloud-workspace.md), with separate loaded state and source-aware revalidation.

```
<skill-root>/
  SKILL.md           # required: YAML frontmatter + markdown body
  scripts/           # optional: shell/node/bash scripts
    *.sh | *.ts | *.js | *.mjs | *.cjs
  references/        # optional: static files the agent reads via `os.fs.read`
```

## Frontmatter

```yaml
---
name: check-gmail-inbox          # required, kebab-case, unique
description: "Check Gmail inbox" # required, ≤ ~200 characters
version: 0.1.0                   # required, free-form string (SemVer recommended)
requires_tools:                  # informational list of tools the skill expects
  - browser.navigate
  - browser.read_aria
requires_scripts:                # only these names may be invoked via skill.run_script
  - fetch-headers.sh
env_keys:                        # optional: secret-looking env names this skill's scripts receive
  - SOME_SERVICE_API_KEY

requires_bins:                   # optional: external programs the skill runs ("a|b" = either one)
  - gh
install:                         # optional: install line shown when one is missing (or one string)
  darwin: "brew install gh"
dangerous: true                  # if true, marks the skill as dangerous (for human readers)
---
```

Validation:

- `name` matches `^[a-z0-9][a-z0-9-]{0,62}[a-z0-9]$`.
- All fields are strictly typed; lists must contain non-empty strings.
- Unknown keys are ignored (forward-compat), but invalid types are an error.
- `env_keys` entries must be environment variable names (`A-Z`, `0-9`, `_`).

### Script environment and `env_keys`

`skill.run_script` gives a script the same filtered environment as `os.shell.run`: secret-looking variables (API keys, tokens, passwords) loaded from `<stateDir>/.env` are removed, except names listed in `tools.shell.envPassthrough`. A skill that needs its own service key declares it in `env_keys`, and then only that skill's scripts receive it, read from the agent's environment (which includes `.env`) for that run. Another skill's scripts and `os.shell.run` still get it filtered out, so the user only has to put the key in `.env`. The agent's own provider keys and bot tokens (`KNOWN_SECRET_ENV_VARS` in `src/sandbox/command-env.ts`) are never passed this way, whatever a skill declares. The approval preview lists the declared names (never the values), and the script's output is masked for known secrets like any tool result.

- `requires_bins` and `install` are display-only and never fail a manifest: names that are not bare program names (no `/`, no spaces) and hints over 200 characters are dropped. The desktop's Settings > Skills looks each name up on the app's PATH and shows "needs program gh, not found" with the `install` line for the current platform (`darwin`, `linux`, `win32`, or `any`). A ClawHub/OpenClaw skill's `metadata.openclaw.requires.bins` and `install` (`kind: brew` formula, `kind: node` package) are read when these keys are absent.

## Install locations

| Source     | Path                                     | When it wins              |
| ---------- | ---------------------------------------- | ------------------------- |
| `global`   | `$ATOMIC_AGENT_STATE_DIR/skills/<name>/` | always, if present        |
| `project`  | `./.atomic-agent/skills/<name>/`         | when no global skill has that name |
| `global` (shared) | `~/.agents/skills/<name>/` (or `$ATOMIC_AGENT_SHARED_SKILLS_DIR`) | when no global, plugin or project skill has that name |

A project-local skill cannot replace a global skill with the same `name`: the global copy is used and the project copy is skipped with a warning in the log. A checked-out repository therefore cannot swap out a skill the user installed, or inherit what that skill is trusted to do. Project skills with new names load normally. The shared `~/.agents/skills` folder is where `npx skills` (vercel-labs/skills), Codex, Cline, Pi and Zed put skills installed "for all agents"; those skills are user-level (no folder trust) but have the lowest priority, follow global bans, and a skill folder linked there is confined to its own resolved folder. The `gog-workspace` setup check (`check-gog.sh` with no arguments) runs without an approval prompt only from the global copy (not a project or shared copy); every other skill script, including any project copy, asks first.

## Starter skills

Atomic Agent ships with a set of starter skills that are auto-installed into the global skills directory on first run and refreshed on upgrade (platform-gated where relevant). The current list, with what each one does and what it needs, is the table in [`starter-skills/README.md`](../../../starter-skills/README.md#bundled-skills). The format is open, so users and playbook authors can add their own.

## CLI

```sh
atomic-agent skill install <path|owner/repo[/path]|@owner/slug> [--force] [--yes] [--acknowledge-risk]
                                        # install from a local folder, a GitHub tap, ClawHub (@owner/slug)
atomic-agent skill update [<name>...] [--check] [--yes] [--acknowledge-risk]
                                        # update skills installed from a GitHub tap or ClawHub
atomic-agent skill update --rollback <name>   # restore the copy the last update replaced or skills.sh (skills.sh/owner/repo/skill)
atomic-agent skill uninstall <name>     # remove an installed global skill
atomic-agent skill list                 # list installed skills (project + global) with enabled/disabled state
atomic-agent skill show <name>          # print SKILL.md for an installed skill
atomic-agent skill enable <name>        # re-enable a previously disabled skill
atomic-agent skill disable <name>       # hide a skill without removing its files
atomic-agent skill browse [--source owner/repo]   # browse installable skills (ClawHub + configured taps)
atomic-agent skill search <query>       # search ClawHub + skills.sh + configured taps
atomic-agent skill tap list|add <owner/repo>|remove <owner/repo>   # manage hub taps
atomic-agent skill history [name]       # change log, saved versions, use count
atomic-agent skill restore <name> [--version <id>|archive]   # undo: put back an archived copy or a saved version
atomic-agent skill curate [--dry-run]   # archive unused agent-learned skills now
atomic-agent skill learned [undo <id>]  # skills the agent learned by itself; undo one
atomic-agent skill learned show <id> [--json]     # a learned draft pending review in full, a diff for a patch
atomic-agent skill learned discard <id>           # delete a pending draft; approve from the TUI
```

Local installation is a security scan, `SKILL.md` validation and `cp -r`. Skills can also be installed by name from the [ClawHub](https://clawhub.ai) registry (`@owner/slug`) or a configured GitHub tap (`owner/repo[/path]`). Search also asks [skills.sh](https://skills.sh) and shows its install counts; a skills.sh row (`skills.sh/owner/repo/skill`) is looked up in its GitHub repository and then installed like a tap skill, with the same download limits, scan and gate. skills.sh's search API is undocumented: any network or response-shape problem is a warning and the other sources still answer.

### Install security scan

Every install runs the heuristic scanner (`src/skills/hub/skill-security-scanner.ts`) before anything is copied: local folders (CLI, `POST /api/skills/install`, sidecar `skill_install`), GitHub taps and ClawHub. A local folder is first copied (symlinks as links, never followed) into a private temp folder; that copy is scanned and that same copy is installed, so the folder cannot change between the scan and the copy. Hub and ClawHub installs scan the extracted files on disk. Every regular file is read, whatever its name, because a script can source any other file of the skill; text is read as UTF-8 or UTF-16 (with or without a BOM). Files are never skipped for size: up to 4 MiB a file is scanned whole; a bigger one has its first and last 512 KiB scanned and adds an `oversized-file` finding. A binary file adds `unscanned-binary`. Both are `dangerous` for something that runs (under `scripts/` or `bin/`, a script extension, or a `#!` line) and `caution` for docs and data. Past 64 MiB for one skill, an unreadable file and a symlink that points outside the skill are `dangerous` `unscanned-file` findings; a symlink inside the skill adds nothing, its target is scanned as its own file. PowerShell download-and-run (`irm … | iex`, `iex (New-Object Net.WebClient).DownloadString(…)`) is `dangerous` like `curl | sh`. ClawHub's own verdict is merged in: `malicious` is `dangerous`, `suspicious` and `unknown` (no scan result) are `caution`.

The verdict gates the install (`enforceScanGate`):

- `ok` installs.
- `caution` needs an explicit yes. The CLI asks `[y/N]` in a terminal; `--yes` answers it for scripts; without a terminal and without `--yes` the install is refused. The HTTP route answers 428 `needs_confirmation` with the findings and a `scanId`, and installs on a retry with `confirm: "<scanId>"`; the sidecar fails the request unless `confirm` is the id its error named. The id is a hash of the verdict and findings, so a yes covers only the findings that were shown: if the folder changed, the retry is refused with the new id. The TUI shows its confirm modal.
- `dangerous` is refused unless `--acknowledge-risk` (HTTP/sidecar `acknowledgeRisk: "<scanId>"`); `--yes` and `confirm` do not override it.

The scan is a tripwire, not a sandbox: a clean verdict does not prove a skill is safe.

### Hub skill lock and updates

A skill installed from a GitHub tap or ClawHub gets a `.atomic-skill-lock.json` file in its folder: the source, the identifier, the exact version that was downloaded and scanned (GitHub: the commit the download was pinned to, plus the git tree sha of the skill folder; ClawHub: the registry version, also pinned for the download and the registry verdict), the scan id and verdict, and a sha256 digest of every file in the folder (the lock file itself excluded). A lock file shipped inside a download or a local folder is dropped; local installs never get one, so `skill update` leaves them and the starter skills alone.

`skill update --check` asks each source for its latest version and prints what is outdated. `skill update` stages each outdated skill in a temp folder and runs the same scan and gate as `skill install`; a refused scan keeps the installed version, and a `dangerous` verdict still needs `--acknowledge-risk`. A third-party skill is never replaced without the person agreeing: in a terminal, `skill update` prints the version change (current -> new) and the scan verdict with its findings and asks `[y/N]` before the installed copy is touched; `--yes` is the explicit opt-in that skips the question; without a terminal and without `--yes` it only reports what has an update and replaces nothing. A skill whose files no longer match the digest was changed by hand: it is reported and never overwritten (reinstall with `--force` to discard the changes). Before the swap the previous copy is moved to `skill-backups/<name>/` next to the skills folder (never inside it, where it would load as a second skill) and put back if the swap fails; `skill update --rollback <name>` swaps it back later. Nothing checks for or installs updates in the background.

## Agent tools

- `skill.view({ name })` reads `SKILL.md`, strips the frontmatter, and stores the skill body in `session.loadedSkills`. A repeated `skill.view` for the same skill does not grow the prompt (cached for the session). Read-only, no approval required.
- `skill.run_script({ skill, script, args?, timeoutMs? })` executes `scripts/<script>`. Only scripts listed in `requires_scripts` are allowed; any path outside `scripts/` is rejected. Always **dangerous**: routed through the approval gate, with a preview that includes the skill name, script path, arguments and the names in `env_keys`.

Extensions (`.ts`, `.js`, `.mjs`, `.cjs`) are executed via `node`, `.sh` via `bash`, everything else is run directly (shebang/executable file).

## History, usage and the curator

A same-user process with sufficient filesystem access can still modify the learned files and journal. OS sandboxing (#198 and #199), where enabled, provides the process boundary.

Global skills (`<stateDir>/skills/`) keep a history (ATO-580, [curator](../curator/index.ts)):

- `skill.view` and `skill.run_script` count a use in `<stateDir>/skills-usage.json` (use count, last use).
- Before the agent changes a skill folder with `os.fs.write`, `edit`, `patch`, `move`, `trash` or `restore`, the folder is copied to `<stateDir>/skills-history/<name>/<version>/` (10 versions kept per skill) and the change is appended to `<stateDir>/skills-history/changes.jsonl` (who, what, when). A folder the agent created is recorded as agent-learned. `skill uninstall` is saved the same way. Shell commands are not tracked.
- The curator only considers agent-learned skills: never starters, hub, plugin or hand-written ones, and never one a recurring task names. Unused for 14 days it is marked stale; for 30 days it is moved to `<stateDir>/skills-archive/` (never deleted). The automatic pass is off by default (`ATOMIC_AGENT_SKILL_CURATOR=1` turns it on at boot, at most once a week); `skill curate` runs it by hand and `skill restore` undoes it.

## Self-learning

Self-learning is off by default on this fork. Set `skills.selfLearning.enabled` to `true` to review turns of at least `skills.selfLearning.minSteps` model steps (default 10). The reviewer runs once in the background and may propose a new skill or a patch to an approved learned skill used in the turn. The prompt marks the transcript as recorded data. Incognito, restricted folders, scheduled turns, Fusion workers, skill evaluations and failed or budget-stopped turns skip review.

Local files/documents, shell/script/program output, repository history, clipboard/screen/delegated results, code search and code maps are outside content for learning (W8.1 / ATO-1650). Their source labels are merged into the draft without changing the approval gate's dispatch taint. All eligible proposals still wait for the same TUI decision, including turns without any outside content. Recorded tool text stays inside the escaped data frame. The shared secret detector masks the review request with live runtime-known credentials and refuses proposals containing detected credentials in the body, name or reason, both before saving a draft and before activation; the approved text is never silently rewritten.

The canonical project folder owns the learned state. A session bound to a Fusion project uses that project’s folder, including when it runs from a worktree. Other sessions use their canonical working folder. Drafts are stored in `<stateDir>/learned-projects/<folder-key>/skills-pending/<id>/`, outside skill discovery. The 20-draft limit applies per folder. The approval publishes the skill under the same folder key in `skills/`; other working folders never load it. The project itself carries no approved files or learning history when copied elsewhere.

Use `/learn show <id>` in a regular TUI chat or `atomic-agent skill learned show <id>` from the project folder. The view includes the full Markdown, SHA-256 fingerprint covering the text, action, name, prior version hash and reason. Patch previews also include a diff. Run `/learn approve <id>@<fingerprint>` between turns in the TUI. The in-process TUI opens a fresh full preview and displays a randomly generated, single-use `/learn confirm <code>` bound to the current session and folder for 120 seconds. The fingerprint identifies the reviewed bytes and metadata. It cannot authorize approval from the CLI, even through an interactive terminal or pseudoterminal. Draft previews recheck the current credential inventory and secret patterns before showing any text or diff; a match produces a fixed warning without the value. The CLI directs approval to the TUI and keeps `show --json` available for read-only previews. Desktop CLI callers can review the draft and direct the user to the TUI for approval. When the draft changes, the command refuses the old fingerprint and displays the current review. A patch also checks that the live target is still the version reviewed. An agent tool process cannot approve. Use `discard <id>` to delete a draft. `skill list --json` includes pending rows for the current folder, and the terminal listing displays them on stderr.

The shared `runLearnCommand` helper trusts its in-process caller to supply `confirmedDraft` only after consuming the TUI confirmation. The exact-object check prevents ordinary unconfirmed dispatch. Code already executing in that process has the same authority as the TUI and can construct those references. The TUI owns the random challenge and keeps it out of persistent records and logs.


Activation checks the approved journal entry and its matching marker. It also checks the reviewed fingerprint and serializes decisions with the folder's turn lease. These checks protect the supported activation and discovery paths. An arbitrary process with write access as the same OS user can modify both the journal and marker, so their agreement alone provides no isolation from that process. Shell classification adds an approval check for recognizable commands. The OS sandbox in [PR #198](https://github.com/Edo771977/Atomic-Agent/pull/198) and the follow-up tracked in [issue #199](https://github.com/Edo771977/Atomic-Agent/issues/199) address the separate process boundary. The Safe Mode sandbox merged in #198 is opt-in. When applied to the child with a profile that denies writes to the protected paths, it can stop those changes. The guarantee depends on the effective sandbox profile and filesystem permissions. A terminal wrapper or an altered origin marker cannot grant UI consent. Command classification and the origin marker alone cannot authenticate a person or confine arbitrary same-user code.


The protected-skill write check uses command destinations, working directory changes and path evidence from variables. It recognizes common file operations, archive extraction, selected Git worktree changes, npm install prefixes, launchers, and literal input passed to a shell. Reads, ordinary script execution and output to unrelated temporary paths keep their usual rules. This check cannot determine the contents of a script file, arbitrary piped input, or a destination computed at runtime without path evidence. Its coverage does not include `awk` in-place edits, `sponge`, `vim` or `ex` commands, `rclone`, `scp`, `sqlite3` or inline Python and Node scripts. Confinement for arbitrary programs depends on the OS sandbox and filesystem permissions.

The classifier follows simple `gh repo clone` and `glab repo clone` destinations. Other third-party clients, client aliases and delegated Git options can change where a clone lands. Known launchers expose their literal command and supported options. Arbitrary wrappers can change arguments, environment and working directory. For `find`, the check understands literal `-exec`, `-execdir`, `-ok` and `-okdir` commands and simple predicates. A confirmation prompt does not grant trust, and an interpreter or script delegated by `find` can compute additional paths. The check follows literal `sudo -D` or `--chdir` when supplied. The target user's login shell, sudo policy and command wrappers can change the effective working directory. `nohup` and `setsid` preserve classification of the visible command. A process started separately without the inherited tool-origin marker cannot be identified by that marker. The TUI owns approval independently of process origin.

When patch input comes from stdin or `-i` and the command supplies no output or original file, the write check treats its effective directory as a possible write tree. Recognized tar, 7z and unzip extraction has the same rule for its destination. Starting such a command in the home directory can require `trust_config` because a member can land under the protected skills tree. Extracting into a separate project or temporary directory limits that scope. The check does not inspect patch or archive contents, which can come from a stream or change before execution. Trust approval for these writes stays per operation. Fusion workers refuse `trust_config` automatically, so a worker cannot complete a patch or extraction from the home directory when it requires this approval.

Shell analysis follows supported literal input from `printf`, `echo` and heredocs. It does not evaluate arbitrary format strings or generated scripts. Quoted heredoc data stays literal until a command consumes it as code. Unquoted heredocs can run command substitutions. If a quoted heredoc lacks a closing delimiter line, the classifier conservatively scans the trailing text for executable substitutions. Computed directory lookups such as `dirname`, `find` piped through `while read`, and `coproc` can obscure the effective destination. Git coverage does not model writes specific to `sparse-checkout set`, `bisect start` or `format-patch -o`. Safe Mode and filesystem permissions provide containment when static inference cannot establish a path.

The shell classifier has limited support for ANSI-C quoted apostrophe escapes before heredocs, including recognition of the terminator and resuming the scan afterward. Defaults embedded in a larger word and a single quote within a double-quoted parameter expansion can also obscure the following heredoc or its destination. A tar extraction with an unresolved final directory immediately under HOME, such as `tar -xf archive -C "$HOME/$DIR"`, supplies no evidence that the destination is in a protected tree. Safe Mode and filesystem permissions still apply to the executed command.

The linter limits a learned skill to 16 KiB, 500 body lines and a one-line description of at most 300 characters. Invisible characters and text controls are refused using the project lesson rules. The linter also rejects scripts, environment keys and possible secrets. The hub scanner checks proposals again at approval. The prompt sees text only when its content hash matches both the marker and an approval entry in the protected learned journal: the name and description are in the catalog and `skill.view` loads the body. Turning the feature off stops discovery and loading. Existing chat transcripts retain historical tool results.

The learned list retains the approval ID and history. Use `/learn undo <id>` or `atomic-agent skill learned undo <id>` to archive a creation or restore the previous version of an update. Only the newest live change of a skill can be undone. From the same folder, use `atomic-agent skill history <name> --learned` to inspect snapshots or `atomic-agent skill restore <name> --learned` to restore an approved version. To share a skill globally, explicitly install its approved folder with `atomic-agent skill install <path>` from the local CLI. HTTP and sidecar installs refuse to promote a project-scoped learned skill.

When a local session has an approved learned skill available, it also uses the workspace skill catalog for its working folder. This includes its trusted native project skills and the usual global, plugin and shared entries. The local path still leaves project instruction files and cloud compatibility skill directories out of the prompt.


## Prompt and KV-cache

The stable prompt prefix contains only `name: description` of installed skills (see `src/prompt/stable-prefix.ts`). A skill body enters the prompt **only** after `skill.view` and stays there until the end of the session as a stable part of the tail. This means one KV-cache invalidation per session, not per step.

## Example: `echo`

```
echo/
  SKILL.md
  scripts/
    say.js
```

`SKILL.md`:

```markdown
---
name: echo
description: "Echo CLI arguments back to stdout"
version: 0.1.0
requires_scripts: [say.js]
dangerous: false
---

Invoke `skill.run_script` with `skill: echo`, `script: say.js` and arbitrary `args`. The script will print `"said <args>"`.
```

`scripts/say.js`:

```js
process.stdout.write("said " + process.argv.slice(2).join(" "));
```

## Explicit boundaries

- Skills are **data + scripts**, not plugins: they cannot dynamically register new tools or `require` native modules.
- Sources are local folders, GitHub taps (`owner/repo[/path]`), and the ClawHub registry (`@owner/slug`), not arbitrary URL fetches.
- Scripts run only with explicit user approval, and only those listed in `requires_scripts`.
