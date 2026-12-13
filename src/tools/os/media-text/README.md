# Media text

Status: current
Owner: src/tools/os/media-text/

[media-text.ts](media-text.ts) is the existing opt-in extraction helper for photos
and audio, with its original defaults and behavior. It has no new caller.
[media-text-consumer.ts](media-text-consumer.ts) is a separate inert host function
for a single human-selected project-relative audio file. It registers nothing,
has no production caller, and does not depend on or construct a file index.
Images return `le immagini arriveranno in una fase successiva`; no vision or
remote provider is called.

The host must supply every capability: the real `ReadTargetCheck`, current
session roots and protected paths, owning `ApprovalGate`, live credential masker,
private temporary-directory attestation, whisper model resolution, binary lookup,
and live offline/origin policy. There are no permissive security defaults.
Binary resolution must only locate installed executables, never install them.
Model resolution can reuse `resolveWhisperModel`; both ready and missing catalog
results retain its existing shape. Missing or unverifiable capabilities return
`ask-human`, allowing a new ordinary file or installed model choice.

## Admission and consent

Both the spelling and native real destination must remain within the session's
roots and pass `checkRead` as `os.fs.read`. Protected files and directory roots
are checked in both forms. The file must have a verifiable regular-file identity
and one hard link: without scanning protected directories, additional links have
unverifiable provenance, so the person is asked for a normal standalone copy.
Protected-input and identity checks run before `checkRead`, preventing approval
questions for files this consumer must refuse. The same inspection runs after
each guard await, so changing a file or protected-input list cannot escape it.
Internal symbolic links are supported; escaping links are refused. Native
realpath handles Windows case and 8.3 aliases. Parent identities and
dev/inode/size/mtime/ctime are rechecked around consent and descriptor reads.
Windows `.` and `..` path components are ordinary relative traversal subject to
those same admission rules; other components ending in a dot or space are refused.
This is scope discipline, not isolation against compromised same-account code.

File consent is explicit and one-shot at every approval level. It shows relative
file, bytes, 120 s and `trascrizione su questo computer, nessun invio al provider`.
Each consent wait expires after five minutes. It cannot authorize another file
or a model download. Approval presentation masks exposed requests, observers and
decision errors while the gate retains its semantic policy targets privately.

Only after consent does the consumer open the pinned canonical file and read
bounded bytes through that descriptor. The engine gets a random-named private
copy, never the project pathname. The supplied private folder must already exist
outside the project. Its host spelling is canonicalized first, so macOS `/var`
and Windows short TEMP aliases work; scope and privacy checks use the resolved
destination. The host must attest it, each audio request directory, and every
model staging directory created beside the model. POSIX modes alone do not attest Windows privacy:
the future Windows caller must verify the inherited owner-only ACL. Copies use
exclusive creation and mode 0600; request directories and model partials are
removed on success, error, denial, timeout and cancellation. Cleanup failure has
a fixed human-recovery message. Abrupt termination of the parent can leave a
temporary copy; this function installs no persistent sweeper.

## Local engine and download

Input is at most 25 MiB. ffmpeg conversion also has a 25 MiB ceiling; reaching it
returns to the human instead of silently transcribing a truncated conversion.
Conversion and transcription share one 120 s processing deadline, including
descriptor read and private-copy creation. The runner implements the shared
`RunProcess` argv/result contract, with no shell, a 1 MiB raw capture safety bound
and owned process-tree termination. It normally waits for native close before cleanup.
The old `runProcess` helper's limits and behavior are unchanged.

After stop, inherited pipes cannot delay cleanup indefinitely: after the bounded
kill attempt, a one-second grace destroys stdout/stderr and returns a fixed stopped
result. The complete stop bound is six seconds on Windows (five for taskkill plus
one for pipes) and one second on POSIX. Late close/data events publish no text.

Conversion fixes a demuxer for every supported extension and allows only the
`file` protocol; it never autodetects a playlist or concat input. MOV external
tracks and absolute references are explicitly disabled, following the
[FFmpeg format contract](https://ffmpeg.org/ffmpeg-formats.html#mov_002fmp4_002f3gp).
Both child processes run in the private request directory. Monotonic deadline
checks also withhold a result if synchronous masking overran the timer.

An installed model does not start the download transport. A missing model asks
for a separate one-shot approval naming source URL, exact size and SHA-256.
Offline, forbidden origins and offers above 512 MiB return to the human before
any download. A model download has a separate ten-minute deadline.
Installed-binary lookup and the ffmpeg-or-WAV requirement run before model
resolution and before any model download consent, avoiding unusable downloads.

[media-text-download.ts](media-text-download.ts) reuses `downloadFile` through a
one-request loopback relay. The shared downloader follows redirects and has no
per-hop policy or streaming-size hook, so this private relay admits each origin,
uses manual redirects and enforces the byte bound before forwarding chunks.
No global fetch/dispatcher is replaced, ambient bearer tokens are not forwarded,
and the relay serves only this request's model, never a project file. Live policy
is checked on redirects, streaming and before publication. Downloaded bytes are
hashed through a verified descriptor, then renamed atomically into the
canonical model directory outside the project. A private `mkdtemp` stage is
created beside the destination, attested by the host and pinned by identity, so
the audio temporary directory may be on another volume. Parent and stage identity
are checked around the transfer and publication; host aliases are canonicalized
and rechecked before rename. The entire stage, including all partials, is removed
on success or failure. There is no non-atomic copy fallback.

## Result and validation

Whole transcript fields are credential-masked before line selection and control
marker neutralization. The returned text has a nonce-framed untrusted-data
label, fits 16 KiB UTF-8 including its frame, and retains only complete lines.
Results carry the masked relative file, `mode: "locale"`, `untrusted: true`,
`incomplete` and a fixed recovery reason when stopped. Oversized output may
include a bounded partial transcript with `ask-human`; timeout/cancel publishes
no transcript, including late engine responses. Process and transport errors
never become raw result text. No transcript cache, memory, project, technical
history, sidecar or trace writer is present.

Default adjacent tests use simulated filesystem, process, fetch, clock and real
in-memory approval-gate behavior. Native tests run only with explicit flags:

- `ATOMIC_AGENT_MEDIA_TEXT_HOST_TESTS=1`: 20 repetitions of descriptor identity
  checks and a real loopback server, including valid/hash/size/offline transfers,
  exact request counts, atomic publication and partial cleanup.
- `ATOMIC_AGENT_MEDIA_TEXT_E2E=1`: installed ffmpeg, whisper.cpp and an explicitly
  selected `ATOMIC_AGENT_WHISPER_MODEL`, own one-second WAV, 20 iterations, zero
  fetches, private-copy cleanup and residual-process checks. Missing prerequisites
  print `NON ESEGUITA` and skip: they are never reported as a passed native proof.

Future integration still needs the TUI `/media-text` command, a disabled-by-default
configuration option, session composition (real guards, policy, masking and
temporary-folder ACL attestation), and a user guide. Images/providers require a
separate later admission and egress review. Catalog descriptors, schemas and
stable prompt-prefix bytes remain unchanged.
