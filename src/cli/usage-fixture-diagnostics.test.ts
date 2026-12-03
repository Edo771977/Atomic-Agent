import { it } from "vitest";
import assert from "node:assert/strict";
import { registryFailureLabels } from "./usage-fixture-diagnostics.js";

it("projects synthetic registry failures into fixed categories only", () => {
  const rows = new Map([[1, { pid: 1, ppid: 2 }], [2, { pid: 2, ppid: 0 }], [0, { pid: 0, ppid: 0 }]]);
  assert.deepEqual(registryFailureLabels(new Error("indeterminate"), rows, 1, "win32"), ["registry-indeterminate", "ancestry-ended"]);
  assert.deepEqual(registryFailureLabels(new Error("indeterminate", { cause: new Error("private input") }), rows, 1, "win32"), ["registry-indeterminate", "cause-other", "ancestry-ended"]);
  assert.deepEqual(registryFailureLabels(new Error("indeterminate", { cause: new Error("Tool runner Job identity is indeterminate") }), rows, 1, "win32"), ["registry-indeterminate", "cause-job-identity", "ancestry-ended"]);
  assert.deepEqual(registryFailureLabels(new Error("indeterminate"), new Map(), 1, "win32"), ["registry-indeterminate", "ancestry-caller-missing"]);
  assert.deepEqual(registryFailureLabels(new Error("indeterminate"), new Map([[1, { pid: 1, ppid: 2 }]]), 1, "win32"), ["registry-indeterminate", "ancestry-parent-missing"]);
  assert.deepEqual(registryFailureLabels(new Error("indeterminate"), new Map([[1, { pid: 1, ppid: 2 }], [2, { pid: 2, ppid: 1 }]]), 1, "win32"), ["registry-indeterminate", "ancestry-cycle"]);
  const long = new Map(Array.from({ length: 130 }, (_, i) => [i + 1, { pid: i + 1, ppid: i + 2 }]));
  assert.deepEqual(registryFailureLabels(new Error("indeterminate"), long, 1, "win32"), ["registry-indeterminate", "ancestry-depth"]);
});
