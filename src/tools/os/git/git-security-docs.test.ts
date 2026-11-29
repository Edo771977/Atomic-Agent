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
