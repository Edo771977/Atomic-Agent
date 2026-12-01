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

describe("round 4.5: platform interpretation and proxy evidence",()=>{
  it("records Linux drive-looking paths as scp destinations",()=>{
    expect(readme()).toContain(String.raw`On Linux, C:\repo is an scp-style destination with host C`);
  });
  it("ties the Windows empty-proxy claim to the critical real Git test",()=>{
    expect(readme()).toContain("The empty-proxy behavior is verified on Git for Windows 2.56.0");
    expect(readFileSync(new URL("./git-network-barrier.test.ts",import.meta.url),"utf8")).toContain("empty GIT_PROXY_COMMAND neutralizes core.gitProxy in real Git");
    expect(readFileSync(new URL("../../../../scripts/run-windows-core-tests.mjs",import.meta.url),"utf8")).toContain("'src/tools/os/git/git-network-barrier.test.ts'");
  });
});

it("round 5.5: records remaining filters and hooks and targeted read guards",()=>{
 for(const row of [
  "| `filter.<driver>.clean` | status, diff, add, unstage, checkout, commit |",
  "| `filter.<driver>.smudge` | checkout |",
  "| diff.external | diff |",
  "| `diff.<driver>.textconv` | diff, show, log -p, blame |",
  "| core.alternateRefsCommand | fetch, pull |",
  "| post-checkout | checkout, clone |",
  "| pre-commit | commit |",
  "| commit-msg | commit |",
  "| post-commit | commit |",
 ])expect(readme()).toContain(row);
 expect(readme()).toContain("The workspace Git prefix does not neutralize filters, diff.external, textconv or alternateRefsCommand");
});

it("round 5.6: documents hook races and source files outside the inspector",()=>{
 expect(readme()).toContain("A hook already active in the repository can change a later remote URL between fetch-all transfers");
 expect(readme()).toContain("earlier transfers are not rolled back");
 expect(readme()).toContain("Source shallow and config include.path/includeIf are not inspected");
});
