import { expect, it, vi } from "vitest";
vi.mock("node:os", async original => ({ ...await original<typeof import("node:os")>(), homedir: () => "/" }));
import { redactRunJsonEvent } from "./run-json-redaction.js";

it("uses a folder name instead of ~/ when home is the filesystem root", () => {
  expect(redactRunJsonEvent({ type: "start", cwd: "/workspace/demo" }, []).cwd).toBe("demo");
  expect(redactRunJsonEvent({ type: "start", cwd: "/" }, []).cwd).not.toMatch(/^~/);
});
