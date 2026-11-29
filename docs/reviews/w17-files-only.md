# W17: files-only rewind

Status: current
Owner: src/http/

Source commits: c03d7be740f71b45ac29b12da051485d1810a026 and aa1f514effc401b5c6269f686f70028d051abee1, imported individually with cherry-pick -x from upstream #1772.

The upstream early-return restore bypassed the fork's TurnController lock and plan/revision checks. The adapted option shares the existing locked path, including reloading and checking the transcript before and after restoring files. It exits before saving chat state, releasing its Privacy Shield vault, clearing progress or dropping checkpoints. The original skip and copy-integrity behavior stays in that path. A failed restore reports partial: true; acceptFailed can acknowledge failures without deleting copies or cutting chat. Preview advertises filesOnly without changing planHash or transcriptRev calculation. No previousReplies archive is enabled (#1570/#282).

Tests were added before production edits. The baseline run failed 6 tests (51 passed, 1 platform skip), demonstrating the missing capability, chat truncation, invalid double-false acceptance and the changed lock/state expectations. After adaptation all 57 tests passed (1 platform skip) across the three rewind suites. The lock suite runs every case with and without conversation restoration. IO tests bind preview revisions, preserve whole session/copy records and report skips, damaged copies and partial results. Named-session tests exercise all four roles and private/unknown equivalence through the actual HTTP listener.

Final checks: npm ci, lint, imports:check, typecheck:tests and docs:check pass. The area run has 3992 passed, 9 skipped and 19 failed. Eighteen failures reproduce on unchanged main (Windows symlinks/token registry, HTTP chunk parsing and a POSIX-path fixture); the remaining concurrent record test passes on main and on an isolated branch repeat (10/10). No suite is reported as fully passing. [Recorded results](w17-verification.json).
