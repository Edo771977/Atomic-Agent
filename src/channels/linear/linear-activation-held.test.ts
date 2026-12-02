import { existsSync } from "node:fs";
import { expect, it } from "vitest";
import { EXTRA_CHANNELS } from "../channel-catalog.js";
import { buildTunnelRouteTable } from "../../http/tunnel-route-table.js";
import { buildRouteTable } from "../../http/route-table.js";
import { getStateSecretPaths, getTrustConfigPaths } from "../../config/config-file.js";
import { join } from "node:path";
import { tmpdir } from "node:os";
import * as types from "./linear-types.js";

it("keeps Linear unregistered until session, credentials, taint and publication gates are integrated", () => {
  expect(EXTRA_CHANNELS.some(channel => channel.id === "linear")).toBe(false);
});
it("does not ship the candidate's credential resolver, autonomous listener, turn dispatcher or comment approvals", () => {
  for (const path of ["index.ts", "linear-channel.ts", "linear-api.ts", "linear-approval-bridge.ts", "linear-inbound-handler.ts"]) {
    expect(existsSync(new URL(path, import.meta.url)), path).toBe(false);
  }
});
it("does not add an unauthenticated Linear listener or configuration/status route", () => {
  expect(buildRouteTable().filter(route => /linear/i.test(route.path))).toEqual([]);
  expect(buildTunnelRouteTable().map(route => route.path)).toEqual(["/webhooks/{name}"]);
});
it("does not expose a credential resolver and preserves both existing protected credential inventories", () => {
  expect((types as Record<string, unknown>).resolveLinearSecret).toBeUndefined();
  const stateDir = join(tmpdir(), "w221-inert-path-fixture");
  const paths = { stateDir, userConfigFile: join(stateDir, "config.json"), localModelsDataDir: join(stateDir, "models") };
  for (const inventory of [getTrustConfigPaths(paths), getStateSecretPaths(paths)]) {
    expect(inventory).toContain(join(stateDir, ".env"));
    expect(inventory).toContain(paths.userConfigFile);
  }
});
