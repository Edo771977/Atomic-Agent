import { render } from "ink-testing-library";
import { describe, expect, it, vi } from "vitest";

import { StatusBar } from "../components/status-bar.js";
import { fakeSession } from "../test-fixtures.js";
import { createInitialTuiState } from "../tui-state.js";

describe("terminal pet in the top bar (ATO-2513)", () => {
  it("is not there by default", () => {
    const state = createInitialTuiState(fakeSession());
    const { lastFrame } = render(<StatusBar state={state} brand={false} />);
    expect(lastFrame() ?? "").not.toContain("(o.o)");
  });

  it("shows its face and what the agent does once /pet turned it on", () => {
    const state = { ...createInitialTuiState(fakeSession()), pet: true };
    const { lastFrame } = render(<StatusBar state={state} brand={false} />);
    expect(lastFrame() ?? "").toContain("(o.o)");
    expect(lastFrame() ?? "").toContain("idle");
  });
});

it("drops a prior chat's completion flash on session switch", async () => {
  const view = (sessionId: string) => ({
    ...createInitialTuiState(fakeSession({ sessionId })),
    pet: true,
  });
  const a = view("a");
  const { lastFrame, rerender, unmount } = render(<StatusBar state={a} brand={false} />);
  try {
    const ended = { message: "hi", outcome: "completed" as const, reason: "", stepCount: 1, durationMs: 2, finishedAt: Date.now() };
    rerender(<StatusBar state={{ ...a, runHistory: [ended] }} brand={false} />);
    await vi.waitFor(() => expect(lastFrame()).toContain("done"));
    rerender(<StatusBar state={view("b")} brand={false} />);
    await vi.waitFor(() => expect(lastFrame()).toContain("(o.o)"));
  } finally {
    unmount();
  }
});