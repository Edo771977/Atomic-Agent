import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
const readme=()=>readFileSync(new URL("./README.md",import.meta.url),"utf8");
describe("round 4.4: configured program coverage is explicit",()=>{
  it("records each configured program and its invoking tools",()=>{
    for(const row of [
      "| credential.helper | fetch, pull, push, clone |",
      "| pre-push | push |",
      "| reference-transaction | init, add, checkout, commit, remote, fetch, pull, push, clone |",
      "| post-merge | pull |",
      "| core.fsmonitor | status, diff, add, checkout, commit, pull |",
    ])expect(readme()).toContain(row);
    expect(readme()).toContain("core.hooksPath");
    expect(readme()).toContain("workspace sandbox");
  });
});
