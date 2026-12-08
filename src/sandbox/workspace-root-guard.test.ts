import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, parse } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildOsSandboxPolicy } from "./os-sandbox.js";

const base = realpathSync.native(mkdtempSync(join(tmpdir(), "workspace-root-guard-")));
const home = join(base, "Users", "Fixture Owner");
const project = join(home, "project");
mkdirSync(project, { recursive: true });
afterAll(() => rmSync(base, { recursive: true, force: true }));
const build = (root: string, hostHome = home) => buildOsSandboxPolicy({ workspaceRoots: [root], home: hostHome, network: false });

describe("workspace root admission (#1827 wave 1)", () => {
  it.each([home, dirname(home), parse(home).root])("refuses home, an ancestor or filesystem root: %s", root => {
    expect(() => build(root)).toThrow(/workspace.*home|workspace.*root/i);
  });
  it("accepts a normal project beneath home", () => {
    expect(build(project).workspaceRoots).toEqual([realpathSync.native(project)]);
  });
  it("refuses a named ancestor when home itself links outside that tree", () => {
    const namedParent = join(base, "named-users");
    mkdirSync(namedParent);
    const namedHome = join(namedParent, "owner");
    symlinkSync(home, namedHome, process.platform === "win32" ? "junction" : "dir");
    expect(() => build(namedParent, namedHome)).toThrow(/workspace/i);
  });
  it("refuses a second broad root even alongside a safe project", () => {
    expect(() => buildOsSandboxPolicy({ workspaceRoots: [project, home], home, network: false })).toThrow(/workspace/i);
  });
  it("resolves a junction/symlink before admitting a workspace", () => {
    const alias = join(base, "home-alias");
    symlinkSync(home, alias, process.platform === "win32" ? "junction" : "dir");
    expect(() => build(alias)).toThrow(/workspace/i);
    expect(build(join(alias, "project")).workspaceRoots).toEqual([realpathSync.native(project)]);
  });
  it.runIf(process.platform === "win32")("refuses C:\\, C:\\Users\\name, mixed case and real 8.3 spellings", () => {
    // The fixture uses the host's actual Windows volume and Users-shaped tree.
    for (const root of [home.toUpperCase(), home.toLowerCase(), dirname(home).toUpperCase(), "C:\\", "Z:\\"]) {
      expect(() => build(root)).toThrow(/workspace/i);
    }
    const short = execFileSync("C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `$f=New-Object -ComObject Scripting.FileSystemObject; $f.GetFolder('${home.replaceAll("'", "''")}').ShortPath`], { encoding: "utf8" }).trim();
    expect(short).toMatch(/~/); // Native short names must really be exercised.
    expect(realpathSync.native(short)).toBe(realpathSync.native(home));
    expect(() => build(short)).toThrow(/workspace/i);
    expect(build(join(short, "project")).workspaceRoots).toEqual([realpathSync.native(project)]);
  });
});
