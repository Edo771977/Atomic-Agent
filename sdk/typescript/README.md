# @atomicagent/sdk (TypeScript)

A private, dependency-free Node client for this fork's NDJSON sidecar. Build it from the repository with `npm ci` followed by `npm run build --prefix sdk/typescript`. This emits `sdk/typescript/dist`; the root `npm run build` is a separate build. `npm run typecheck:tests --prefix sdk/typescript` checks SDK source and tests explicitly, outside the root test-debt ledger. There is no npm publication or install hook.

## Requirements and launch

Use Node >=25.7 and the sidecar from the same fork checkout. Pass the built entry point explicitly, especially on Windows:

```ts
import { AtomicAgent } from "./sdk/typescript/dist/index.js";

const agent = new AtomicAgent({
  binary: "C:/work/Atomic-Agent/dist/sidecar/main.js",
});
try {
  const thread = await agent.startThread({ workingDir: process.cwd() });
  const result = await thread.run("List the TODOs in this repo");
  console.log(result.finalResponse);
} finally {
  await agent.close();
}
```

The default executable is `atomic-agent-sidecar` on PATH. `.js`, `.mjs` and `.cjs` paths run with the current Node executable. Native executables run directly, without a shell; Windows `.cmd` shims are not supported. The single-file release binary has no sidecar mode. Paths with spaces are passed as arguments, without shell interpolation.

`env` overlays `process.env`, except that stdio launch omits inherited `ATOMIC_AGENT_API_KEY` and `ATOMIC_AGENT_TOKEN`. These serve-owner/launch credentials are unnecessary for stdio: explicitly supplying either name with a defined value rejects with `invalid_options` before spawning; `undefined` is allowed as redundant removal. Matching is case-insensitive, including on Windows, and the parent environment is unchanged. Other environment entries keep their existing overlay behavior; this is not a general environment sandbox. An inherited `ATOMIC_AGENT_TOOL_CHILD` marker refuses launch before evaluating these options, including empty/`0` markers and attempts to clear or overwrite one. This client does not bypass the fork's tool-child or CLI restrictions.

Startup reserves one owner before reading caller options. A synchronous request reentered from an option getter or argument iterator rejects with `invalid_options`, without queuing another launch; the original request can continue. Options are read once into primitive snapshots, including string arguments and string/undefined environment values. Coercion hooks are not used for launch values. A close/failure during option evaluation prevents spawning, and the inherited marker is checked again immediately before spawn. Normal shutdown retains its existing finite phases.

## Turns, streaming and cancellation

An approval event may advertise `canTurn`. A host may then resolve that pending approval with `grant: "turn"` for workspace writes during its owning turn only. An absent flag means unavailable; the sidecar rechecks live scope and ownership before accepting it. No persistent grant is added.

Each `AtomicAgent` has one client FIFO shared by `run()`, `runStreamed()` and `startThread()`. Only the active run installs an event listener and sends `send_message`; waiting runs remain in the client. The sidecar keeps its own existing locked `executeTurn` dispatch. Use separate agents for parallel sessions.

```ts
const controller = new AbortController();
const { events, result } = thread.runStreamed("Summarize README.md", {
  signal: controller.signal,
  maxSteps: 40,
});
for await (const event of events) {
  if (event.type === "assistant_delta") process.stdout.write(event.payload.text);
}
console.log((await result).reason);
```

Aborting a waiting run removes it locally with `AbortError`; it sends no cancel for its predecessor. Aborting an active run sends one cancel, invalidates its approvals, and waits for both the turn response and cancel acknowledgement before dispatching the next owner. During that drain it ignores late turn data, including replies, deltas and approval prompts; late text cannot become the cancelled result. The same thread can run again after cancel. `thread.cancel()` cancels the active run only and returns false when idle. Returning from a stream iterator has the same queued/active cancellation behavior. Consume a stream continuously or its finite backlog can overflow.

`startThread()` is a FIFO replacement barrier: earlier runs finish first, then `start_session` replaces the active handle. Old handles reject with `thread_replaced`. Its optional signal removes a replacement only while queued; once dispatched it completes or fails under the request deadline. `steer()` targets the active turn and returns false when idle. `director`, `worker`, `reviewer` and `capabilities.project` are explicit fork options; all runtime validation and policy remain on the server.

`close()` rejects waiting work, requests shutdown and closes the connection. Each shutdown/wait phase has a finite timeout (default 5 seconds, maximum 60 seconds); a process that fails to exit is terminated, then killed. Closing is idempotent. Exit, malformed protocol or transport failure settles all pending requests and queued operations and invalidates the session. Fatal teardown sends at most one reserved shutdown control frame, then uses finite EOF/termination/kill waits; the fork owns active turn and worker cleanup. Create another agent after a fatal connection error.

## Explicit approvals

```ts
const agent = new AtomicAgent({
  binary: "/work/Atomic-Agent/dist/sidecar/main.js",
  onApprovalRequest: async (request, { signal }) => {
    // Present the complete request to the operator in your application.
    return await askOperator(request, signal); // explicit boolean decision
  },
});
```

Return a boolean, or `{ approved, reason?, answer? }` for a single decision. There is no built-in automatic approval. Missing, throwing or rejected handlers deny once. Only approval prompts carrying the active session ID can invoke a handler. Duplicate approval IDs within a turn invoke the handler and answer once. Cyclic or oversized handler output is denied once. Remembered `grant`/`grantHost` decisions are refused, including through the low-level transport; those wire fields exist only to mirror the server schema. The low-level transport serializes each frame once and validates that immutable serialized payload, including any `toJSON` or getter output, before dispatch. Each handler receives a turn-lifetime signal. Cancel, completion and exit invalidate late answers and prevent a scheduled callback from starting after its lifetime ends. Handlers that ignore cancellation retain their bounded outstanding slot until they settle; when no slot is free, new requests are denied without invoking another callback. A handler deadline also denies once if the connection is still live.

## Limits and failure behavior

Configure positive integer overrides with `limits`; invalid or unknown keys reject. Byte ceilings are at most 64 MiB, count ceilings 65,536, and request deadlines at most 600,000 ms. Defaults:

| Limit | Default | On exhaustion |
| --- | ---: | --- |
| `maxFrameBytes` | 1 MiB | Incoming oversized/truncated/malformed JSON frame invalidates the connection. Oversized outgoing input rejects before dispatch. |
| `maxPendingRequests` | 64 | Overflow invalidates the connection and rejects every pending request. |
| `requestTimeoutMs` | 60,000 | Any unanswered request, including an entire turn, invalidates the connection. Configure for your turn duration. |
| `maxQueuedRuns` | 32 | Reject the excess waiting operation; keep the active owner. Each queued payload is snapshotted within one frame budget. |
| `maxBufferedEvents` / `maxBufferedEventBytes` | 256 / 2 MiB | Clear the streaming backlog and cancel the active turn before the next dispatch. |
| `maxRunEvents` / `maxRunEventBytes` | 2,048 / 8 MiB | Clear retained history and cancel the active turn before the next dispatch. |
| `maxApprovalsPerRun` | 64 | Cancel the run on excess distinct approval IDs. |
| `maxApprovalHandlers` | 8 | Deny new prompts while external callbacks occupy every slot. |

Event byte counts use the UTF-8 JSON envelope. Frame parsing handles multiple frames and split chunks within the byte cap. Bounded non-JSON boot lines are discarded; JSON-looking malformed frames fail closed. Pending writes are bounded by request count and frame size. Stderr keeps only a private 8 KiB byte tail, cleared on exit; no raw diagnostics are returned to clients.

Failed server requests reject with `AtomicAgentError` (`requestType`, one of the fork's six closed `code` values and its fixed message). Unknown remote codes map to `handler_failed`; remote error messages are discarded. Process launch/exit failures use `SidecarExitedError` (`exitCode`, `signal`, empty compatibility `stderr`). Client limits/lifecycle failures use `SdkError` with a closed code. Their messages discard remote text, server stacks, stderr and private paths, including synchronous launch-validation errors. Ordinary typed session events remain application data: display/store them under your application's own privacy policy.

## Protocol and verification

`src/protocol.ts` mirrors the fork's request/event names, core payloads, approval categories and risk levels without importing runtime code. Project-specific event views are opaque; this client does not implement a project-card UI. Compatibility tests compare these contracts and the closed request-error vocabulary against the fork's source.

Run `npm test --prefix sdk/typescript` to build root and SDK, check SDK test types, then run the SDK suite at one worker. For a wider Vitest selection, build root and SDK first and set `ATOMIC_AGENT_SIDECAR_ENTRY_TEST_BUILT=1`; #372 then reuses that root artifact instead of writing to dist from another test file. Linux/Windows CI perform these builds once before Vitest, with that flag and a separate SDK test-type step. The real SDK process test requires both artifacts and never skips when they are missing. The SDK tests are also registered in the Windows core manifest and the SDK build runs separately in Linux and Windows CI. Unit tests use an inert upstream peer plus a serial peer backed by the fork's actual `TurnController`. The actual compiled-sidecar test uses temporary state/workspace and a scripted loopback HTTP/SSE responder in offline mode with a network tripwire; it tests real turns/approvals/cancel/replacement without a model, real credentials or paid provider. The attempted filesystem write is explicitly denied. The [W40.1 proposal record](../../docs/reviews/w401-typescript-sdk-import.md) records provenance and fail-before evidence.

Session IDs, ping metadata and launch paths are routing/diagnostic data, not authentication credentials or permission grants. The SDK introduces no owner token, serve key or implicit authority. The #370 startup prerequisite was fixed separately by #372; the historical deferral report remains preserved. At publication this client is a proposal awaiting independent review, not a recorded main import.


The optional sidecar request `app_open` accepts `AppOpenPayload` (`sessionId`, `id`)
and returns `AppOpenResult`, a bounded base64 JPEG after explicit host approval.
It is available only when the host enables `tools.apps.enabled`; rendering requires
verified Linux isolation. No HTML, input or runtime bridge is exposed to the client.
The fixed `app_preview_unavailable`, `app_content_changed` and
`app_preview_declined` errors explain prerequisites, reapproval and human Deny.
