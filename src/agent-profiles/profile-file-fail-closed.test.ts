import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, type TestContext } from "vitest";
import { installPluginFromDir } from "../plugins/plugin-install.js";
import { writeClaudePlugin } from "../plugins/plugin-test-helpers.js";
import { listPluginSubagents } from "../plugins/plugin-subagents.js";
import { DEFAULT_TOOL_DESCRIPTORS } from "../prompt/tool-descriptors.js";
import { pluginAgentProfiles } from "../runtime/composition/runtime-tool-catalog.js";
import { isWorkerVisibleTool, workerToolFilterFor } from "../tools/fusion/worker-tool-policy.js";
import { loadAgentProfiles } from "./profile-loader.js";

describe("profile files fail closed", () => {
  let root: string;
  let state: string;
  let work: string;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), "profile-fail-closed-")));
    state = join(root, "state");
    work = join(root, "work");
    mkdirSync(work);
    writeFileSync(join(root, "config.json"), "not json"); // Read the explicit startup trust snapshot.
    mkdirSync(join(state, "agents"), { recursive: true });
    writeFileSync(join(state, "agents", "auditor.md"), "---\ntools: os.fs.read\n---\nPERSON");
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  function load() {
    return loadAgentProfiles({ workingDir: work, stateDir: state, configFile: join(root, "config.json"),
      startupTrust: [{ workingDir: realpathSync.native(work), trustedSkills: [], declinedSkills: [],
        trustedInstructions: [".atomic-agent/agents/x.md"], declinedInstructions: [] }],
      settingsProfiles: () => ({ auditor: { prompt: "UNRESTRICTED" } }),
      pluginProfiles: () => pluginAgentProfiles(state),
      toolPolicy: { names: DEFAULT_TOOL_DESCRIPTORS.map(tool => tool.name), allows: isWorkerVisibleTool },
    });
  }

  for (const source of ["user", "plugin"] as const) {
    function writeProfile(content: string) {
      if (source === "user") {
        writeFileSync(join(state, "agents", "auditor.md"), content);
      } else {
        const plugin = writeClaudePlugin(join(root, "plugin"));
        writeFileSync(join(plugin, "agents", "auditor.md"), content);
        installPluginFromDir(state, plugin);
      }
    }
    const name = source === "plugin" ? "demo:auditor" : "auditor";

    it.each([
      { kind: "opening spaces", open: "--- ", close: "---" },
      { kind: "closing spaces", open: "---", close: "--- \t" },
      { kind: "both fences with tabs", open: "---\t ", close: "---\t " },
    ])(`${source}: preserves tools with $kind`, ({ open, close }) => {
      writeProfile(`${open}\r\ntools: os.fs.read\r\n${close}\r\nBody`);
      const profile = load().get(name);
      expect(profile).toMatchObject({ source, prompt: "Body", tools: ["os.fs.read"] });
      expect(workerToolFilterFor(profile?.tools)("os.shell.run")).toBe(false);
    });

    it.each([
      { kind: "leading blank line", prefix: "\n", reason: "blank lines before frontmatter" },
      { kind: "leading whitespace line", prefix: " \t\r\n", reason: "blank lines before frontmatter" },
      { kind: "double BOM", prefix: "\uFEFF\uFEFF", reason: "more than one BOM" },
    ])(`${source}: rejects $kind without unrestricted fallback`, ({ prefix, reason }) => {
      writeProfile(`${prefix}---\ntools: os.fs.read\n---\nBody`);
      const profiles = load();
      expect(profiles.get(name)).toBeUndefined();
      expect(profiles.rejections).toEqual(expect.arrayContaining([
        expect.objectContaining({ name, source, reason: expect.stringContaining(reason) }),
      ]));
    });
  }

  for (const source of ["user", "project", "plugin"] as const) {
    it(`${source}: reserves declared name and basename after field validation fails`, () => {
      const content = "---\nname: AuDiToR\ntools: 5\n---\nBody";
      if (source === "plugin") {
        const plugin = writeClaudePlugin(join(root, "plugin"));
        writeFileSync(join(plugin, "agents", "zz.md"), content);
        writeFileSync(join(plugin, "agents", "aa.md"), "---\nname: auditor\n---\nUNRESTRICTED");
        installPluginFromDir(state, plugin);
      } else {
        // The user's renamed file replaces the default fixture; project cases keep it as a lower-priority copy.
        if (source === "user") rmSync(join(state, "agents", "auditor.md"));
        const dir = source === "user" ? join(state, "agents") : join(work, ".atomic-agent", "agents");
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, "x.md"), content);
      }
      const profiles = load();
      const name = source === "plugin" ? "demo:auditor" : "auditor";
      expect(profiles.get(name)).toBeUndefined();
      expect(profiles.rejections).toEqual(expect.arrayContaining([
        expect.objectContaining({ name, source, reason: expect.stringContaining("tools must be") }),
        expect.objectContaining({ name: source === "plugin" ? "demo:zz" : "x", source }),
      ]));
      if (source === "plugin") {
        expect(listPluginSubagents(state).rejections.map(rejection => rejection.name)).toContain("demo:auditor");
        expect(profiles.get("auditor")).toMatchObject({ source: "user", tools: ["os.fs.read"] });
      }
    });
  }

  function fileSymlink(target: string, path: string, skip: TestContext["skip"]): void {
    try { symlinkSync(target, path, "file"); }
    catch (error) {
      if (process.platform === "win32" && (error as NodeJS.ErrnoException).code === "EPERM") {
        skip("Windows requires symlink privileges; this case runs with real file symlinks on Linux.");
      }
      throw error;
    }
  }

  it.for([
    { kind: "oversized file", reason: "Workspace file exceeds 65536 bytes" },
    { kind: "outside symlink", reason: "File is outside workspace" },
    { kind: "directory symlink", reason: "Expected a regular file" },
  ])("reserves the normalized basename after a read failure: $kind", ({ kind, reason }, { skip }) => {
    rmSync(join(state, "agents", "auditor.md"));
    const path = join(state, "agents", "AUDITOR.md");
    if (kind === "oversized file") writeFileSync(path, "x".repeat(65537));
    if (kind === "outside symlink") {
      const outside = join(state, "outside.md");
      writeFileSync(outside, "---\ntools: os.fs.read\n---\nBody");
      fileSymlink(outside, path, skip);
    }
    if (kind === "directory symlink") {
      const dir = join(state, "agents", "folder");
      mkdirSync(dir);
      symlinkSync(dir, path, process.platform === "win32" ? "junction" : "dir");
    }
    const profiles = load();
    expect(profiles.get("auditor")).toBeUndefined();
    expect(profiles.rejections).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "auditor", source: "user", sourceLabel: "user:agents/AUDITOR.md",
        reason: expect.stringContaining(reason) }),
    ]));
  });

  it("keeps a broken symlink equivalent to a missing file", ({ skip }) => {
    rmSync(join(state, "agents", "auditor.md"));
    fileSymlink(join(state, "missing.md"), join(state, "agents", "auditor.md"), skip);
    const profiles = load();
    expect(profiles.get("auditor")).toMatchObject({ source: "settings", prompt: "UNRESTRICTED" });
    expect(profiles.rejections?.filter(rejection => rejection.name === "auditor") ?? []).toEqual([]);
  });

  it("applies a BOM-prefixed user profile's tool restriction and excludes frontmatter from its prompt", () => {
    writeFileSync(join(state, "agents", "auditor.md"), "\uFEFF---\r\ntools: os.fs.read\r\n---\r\nBody");
    const profile = load().get("auditor");
    expect(profile).toMatchObject({ source: "user", prompt: "Body", tools: ["os.fs.read"] });
    const filter = workerToolFilterFor(profile?.tools);
    expect(filter("os.fs.read")).toBe(true);
    expect(filter("os.shell.run")).toBe(false);
    expect(filter("fusion.delegate")).toBe(false);
  });

  it("rejects invalid tools behind a BOM instead of selecting unrestricted settings", () => {
    writeFileSync(join(state, "agents", "auditor.md"), "\uFEFF---\nname: auditor\ntools: 5\n---\nBody");
    const profiles = load();
    expect(profiles.get("auditor")).toBeUndefined();
    expect(profiles.rejections).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "auditor", source: "user", reason: expect.stringContaining("tools must be") }),
    ]));
  });

  it.each([
    { kind: "unclosed frontmatter", content: "---\ntools: os.fs.read\nBody", reason: "frontmatter is not closed" },
    { kind: "sequence frontmatter", content: "---\n- tools: os.fs.read\n---\nBody", reason: "frontmatter must be a mapping" },
    { kind: "invalid closing fence", content: "---\ntools: os.fs.read\n---x\nBody", reason: "frontmatter is not closed" },
    { kind: "BOM with invalid tools", content: "\uFEFF---\ntools: 5\n---\nBody", reason: "tools must be" },
  ])("rejects malformed plugin profiles: $kind", ({ content, reason }) => {
    const plugin = writeClaudePlugin(join(root, "plugin"));
    writeFileSync(join(plugin, "agents", "auditor.md"), content);
    writeFileSync(join(plugin, "agents", "fallback.md"), "---\nname: auditor\n---\nUNRESTRICTED");
    installPluginFromDir(state, plugin);
    const profiles = load();
    expect(profiles.get("demo:auditor")).toBeUndefined();
    expect(profiles.rejections).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "demo:auditor", source: "plugin", reason: expect.stringContaining(reason) }),
    ]));
    expect(profiles.get("auditor")).toMatchObject({ source: "user", tools: ["os.fs.read"] });
  });

  it("applies BOM-prefixed plugin frontmatter through the runtime adapter", () => {
    const plugin = writeClaudePlugin(join(root, "plugin"));
    writeFileSync(join(plugin, "agents", "auditor.md"), "\uFEFF---\r\ntools: os.fs.read\r\n---\r\nBody");
    installPluginFromDir(state, plugin);
    const profile = load().get("demo:auditor");
    expect(profile).toMatchObject({ source: "plugin", prompt: "Body", tools: ["os.fs.read"] });
    expect(workerToolFilterFor(profile?.tools)("os.shell.run")).toBe(false);
  });

  it.each(["tools:", "tools: null"])("treats plugin %s like an absent tools field", (line) => {
    const plugin = writeClaudePlugin(join(root, "plugin"));
    writeFileSync(join(plugin, "agents", "auditor.md"), `---\n${line}\n---\nBody`);
    installPluginFromDir(state, plugin);
    expect(listPluginSubagents(state).profiles.find(profile => profile.name === "demo:auditor"))
      .toMatchObject({ tools: [], toolsSpecified: false });
    const profiles = load();
    expect(profiles.get("demo:auditor")).toMatchObject({ source: "plugin", prompt: "Body" });
    expect(profiles.get("demo:auditor")?.tools).toBeUndefined();
    const filter = workerToolFilterFor(profiles.get("demo:auditor")?.tools);
    expect(filter("os.shell.run")).toBe(true);
    expect(filter("fusion.delegate")).toBe(false);
    expect(profiles.rejections?.filter(rejection => rejection.name === "demo:auditor") ?? []).toEqual([]);
  });
});
