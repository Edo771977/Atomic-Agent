# Git tools and remote credentials

Status: current
Owner: src/tools/os/git/

Git read and remote-mutation operations have different resource/approval classes. Preserve subprocess argument handling, host/path validation, credential headers and scope of destructive operations. Credentials must not persist in remote URLs or tool summaries.

W33.1 imports ATO-2731 and applies the shared [argument guard](git-arg-guard.ts) to all fifteen tools. Original input bytes are checked before trimming, repository probes or approvals, without caller/owner exceptions. Every supplied positional operand, path, repository path, message and identity value refuses a leading `-` (including after whitespace), a leading U+2212/U+2013 dash lookalike, or any NUL/LF/CR. Commit messages are values of `-m`: LF/CR remain supported; NUL and a leading dash are refused. Refusals name the tool and field with fixed text and never echo the value. `branch.pattern` is a local display filter and is not passed to Git.

Pathspecs always follow `--`. Bare `-x` and `--foo` are consistently refused even there; use `./-x` or `./--foo` for actual files. Normal revision syntax remains usable, including `HEAD~1`, `HEAD^`, `main..feature`, `@{u}`, tags, SHAs and `:/messaggio`.

Remote destinations are inspected without contacting a server. Every effective URL is checked: `remote get-url --push --all` for push (including fallback to multiple `url` entries and `pushInsteadOf`), and `--all` for fetch/pull. HTTP(S), SSH, Git URLs, scp-like SSH and ordinary local paths are supported. Explicit `helper::` syntax, unknown URL schemes, `ext:`, `fd:` and all `file:` URLs are refused even with URL-data checks disabled. Bare file URLs remain conservatively excluded; use an ordinary local path.

Fetch/pull/clone sources are read-scoped at dispatch. For fetch/pull, configured or rewritten local destinations are checked again through the dispatch-installed read callback before transfer. Fetch and pull validate resolved transports before approval, display resolved URLs without userinfo, and refuse a changed destination after approval. All effective push URLs enter the remote policy and approval. A common subprocess barrier passes `--upload-pack=git-upload-pack` directly to fetch/pull/clone and `--receive-pack=git-receive-pack` to push. It does not use multi-valued `remote.*` configuration overrides; real-transfer tests cover case, includes, includeIf and dotted names. Push branches with leading `+` are refused, including an inferred current branch, to prevent forced refspecs.

Remote-sync consent, organization policy, mutation approvals, protected inputs and B1/egress remain separate requirements. These checks are not a general analysis of arbitrary Git config or hooks; the existing sandbox contracts still apply.

Read [tool instructions](../../AGENTS.md), [Git API helpers](../../../github/README.md), [git registry](index.ts), and adjacent git tests. Remote fetch/pull/push/clone behavior must be checked separately from read-only status/diff/log.

The read tools (`status`, `branch`, `show`, `log`, `blame`, `diff`) are read-scope tools: `repo` and every pathspec, resolved against `repo`, are read targets. Revision validation in `git-runner.ts` delegates to the shared guard; read-scope and protected-file checks still run at dispatch.
