# Favorite models in the TUI

Status: current
Owner: src/tui/

Use `/model favorite add provider/model`, `remove`, `clear`, or list with
`/model favorite`. A bare `add` uses the displayed model. Start with
`--models api/model-a,api/model-b` for a process-local list. The persistent
file stores at most 20 identifier pairs in `model-favorites.json`; its read
limit is 16 KiB. Writes use owner-only atomic replacement. TUI writers
check the previous list under a lock. Other applications can read the same
JSON; concurrent external editors need the same locking protocol to merge edits.

In an idle saved public chat in cloud mode, Ctrl+P stages a favorite for the
next submitted turn. Alt+P goes back when the terminal sends Alt as Meta
(on macOS, enable Option as Meta); Ctrl+Shift+P works where the terminal
distinguishes it. The composer shows the position of the selected model.
The picker leaves a running turn and messages already in the chat queue alone.
Switching chats clears the choice. The ordinary cloud picker retains its
existing behavior; the favorites shortcut uses a per-turn pin.

The host validates the folder's provider policy, the configured API provider
and model, and the project's prior pinned model where present. It repeats
admission against the saved session birth and folder after the runtime FIFO
grants the turn. The regular runtime applies pricing, provider-host checks
and transport policy. The favorite is absent from the following message.

This partially ports upstream #1876 and #1999. Managed model rotation stays
in the existing Local pane: a chat's ordinary per-turn pin cannot select
the model of a shared daemon. The favorites path starts no backend, changes
no global provider settings and initiates no OAuth or CLI sign-in. Local
entries in a shared list remain readable for compatibility and are skipped
by the shortcut. Ctrl+R, Esc and the Ctrl+G menu leader retain their uses.

An individual command or path-rule preview names a staged favorite at its
selected model and endpoint. Selecting or consuming a different reservation
invalidates the preview. Confirmation checks the destination again under the
session FIFO. Optional naming, next-step and experience-review calls use their
own model configuration and are skipped for a reviewed favorite turn.
Context compaction uses a bounded extractive checkpoint for this turn, including
on overflow. It skips model summaries, model token counting, memory flush and
scheduling the background summary at turn close. A manual checkpoint waiting
behind the reviewed turn is cancelled when that turn starts. An operator can
request a fresh checkpoint afterward.
