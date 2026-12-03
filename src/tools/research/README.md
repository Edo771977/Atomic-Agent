# Research from selected web pages

Status: current
Owner: src/tools/research/

`research.deep` takes a question, one to five explicit HTTP(S) source URLs, an exact `provider:model` selection, and a positive USD ceiling. An ordinary operator session can request it. Every invocation asks for explicit approval before retrieving pages or sending the question and admitted text to the pinned model. Guests, incognito sessions, and Fusion workers cannot invoke it.

The tool reads one static page per seed through the existing guarded crawl. It does not discover more pages or execute page code. Research receives the crawl's masked, structured page text and final URL. The model sees each page as untrusted text and returns proposed claims and exact quotations. The report lists checked quotations, unverified claims, numerical conflicts, and skipped sources separately. A verified quotation establishes that the cited text and claimed numbers were found. It does not establish that the source is correct or that a paraphrase follows from the quotation.

Set `judgeContradictions: true` to ask the same pinned model to label up to five numerical flags using their checked quotes. The approval includes this extra use of the model. The labels distinguish different figures for the same measure, different measures, and uncertainty. All flags and citations remain visible when judgement is off, a judge call cannot fit the budget, or it returns an invalid answer.

Every model call uses the pinned provider's attested request limits and verified pricing. When Privacy Shield is enabled, each call gets a fresh vault. The per-run time bound is two minutes after consent. Set `maxMinutes: 1` for a shorter bound. Calls share a per-run budget and also reserve against the runtime's daily ceiling when configured. If the calling turn has a spend cap, Research reserves the approved maximum before reading its first source and settles the recorded request charges on exit. The caller's time cap also bounds the run. If the required ledger or reservation is unavailable, the tool refuses the send. The existing daily ledger shares settled spend across processes. Its in-flight reservations are per process. Cancellation stops new crawl, completion, and file work.

Publishing uses the protected writer in the working directory. Successful publication creates a new Markdown file at an exclusive generated name. If the write is refused or cannot complete, the bounded tool result still contains the report and the unsaved reason.

This port covers the runtime tool and static grammar. Automatic search and subquestion planning, document inputs, page scripts, and dedicated HTTP or TUI entry points are deferred. The follow-up research source changes remain separate.

[Research provenance and upstream mapping](../../../docs/user/upstream-2026-11-triage.md).
