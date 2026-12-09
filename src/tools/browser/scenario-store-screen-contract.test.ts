import { expect, it } from "vitest";
import { SCENARIO_CAPABILITY } from "./scenario-contract.js";
import { SCREEN_ELEMENTS_CAPABILITY, parseScreenElementSnapshot } from "../os/screen/screen-element-contract.js";
it("keeps #1680 and #1691 capabilities inert after adding the host scenario store", () => {
  expect(SCENARIO_CAPABILITY).toMatchObject({ available: false, record: false, replay: false, store: false });
  expect(SCREEN_ELEMENTS_CAPABILITY).toMatchObject({ available: false, backend: false, permissionProbe: false });
  const owner = { sessionId: "ordinary", appId: "project", generation: "1" };
  expect(parseScreenElementSnapshot(JSON.stringify({ version: 1, ...owner, elements: [] }), owner)).toMatchObject({ ...owner, elements: [] });
});
