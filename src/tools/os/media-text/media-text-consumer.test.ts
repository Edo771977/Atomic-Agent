import { whisperModelById, whisperModelUrl } from "../../audio/whisper-models.js";
import { invalidOcrLanguages, mediaLanguageError } from "./media-text-languages.js";
import { frameUntrustedText } from "../../untrusted-tool-output.js";
import { crc32 } from "node:zlib";
import { join, resolve } from "node:path";
import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../../approval/approval-gate.js";
import { requireApproval } from "../../../approval/dangerous-tool.js";
import { runWithApprovalLedger, type ToolApprovalRecord } from "../../../approval/approval-ledger.js";
import { approvalRequestPayload } from "../../../sidecar/approval-payload.js";
import { maskSecrets } from "../../../error-reporting/secret-detector.js";
import { consumeMediaText, type MediaTextConsumerDependencies } from "./media-text-consumer.js";

const fake = vi.hoisted(() => ({
  files: new Map<string, { bytes: Buffer; ino: bigint; size?: bigint; kind?: string; target?: string; mtimeNs: bigint; nlink?: bigint }>(),
  reads: vi.fn(), opened: vi.fn(), closed: vi.fn(), removed: vi.fn(), copied: vi.fn(),
  run: vi.fn(), download: vi.fn(), onRead: undefined as (() => void) | undefined,
  windowsPaths: false, spawn: vi.fn(), execFile: vi.fn(),
}));
vi.mock("node:path", async importOriginal => {
  const actual = await importOriginal<typeof import("node:path")>();
  const paths = () => fake.windowsPaths ? actual.win32 : actual;
  return { ...actual, get sep() { return paths().sep; },
    resolve: (...p: string[]) => paths().resolve(...p), join: (...p: string[]) => paths().join(...p),
    dirname: (p: string) => paths().dirname(p), basename: (p: string) => paths().basename(p), extname: (p: string) => paths().extname(p),
    isAbsolute: (p: string) => paths().isAbsolute(p), relative: (a: string, b: string) => paths().relative(a, b) };
});
vi.mock("node:child_process", async importOriginal => ({ ...await importOriginal<typeof import("node:child_process")>(),
  spawn: (...args: unknown[]) => fake.spawn(...args), execFile: (...args: unknown[]) => fake.execFile(...args) }));
vi.mock("./media-text-process.js", () => ({ runMediaProcess: (...args: unknown[]) => fake.run(...args) }));
vi.mock("./media-text-download.js", () => ({ MEDIA_MODEL_BYTES: 512 * 1024 * 1024, downloadMediaModel: (...args: unknown[]) => fake.download(...args) }));
vi.mock("node:fs/promises", async () => {
  const { resolve, dirname } = await import("node:path");
  const key = (p: string) => resolve(p).toLowerCase();
  const entry = (p: string) => {
    const found = fake.files.get(key(p)); if (found) return found;
    if ([...fake.files.keys()].some(k => k.startsWith(key(p) + (process.platform === "win32" ? "\\" : "/"))) || dirname(p) === p)
      return { bytes: Buffer.alloc(0), ino: BigInt(key(p).split("").reduce((a, c) => a + c.charCodeAt(0), 0)), kind: "dir", mtimeNs: 1n };
    throw Object.assign(new Error("missing"), { code: "ENOENT" });
  };
  const info = (e: ReturnType<typeof entry>) => ({ dev: 1n, ino: e.ino, size: e.size ?? BigInt(e.bytes.length), mtimeNs: e.mtimeNs, ctimeNs: e.mtimeNs,
    mode: 0o700n, nlink: "nlink" in e ? e.nlink : 1n, isFile: () => !e.kind || e.kind === "file", isDirectory: () => e.kind === "dir", isSymbolicLink: () => e.kind === "link" });
  return {
    lstat: vi.fn(async (p: string) => info(entry(p))),
    realpath: vi.fn(async (p: string) => { entry(p); return resolve(fake.files.get(key(p))?.target ?? p.replaceAll("PROJEC~1", "project with spaces")); }),
    open: vi.fn(async (p: string) => { fake.opened(p); const e = entry(p); return {
      stat: async () => info(e), close: async () => { fake.closed(p); },
      read: async (b: Buffer, offset: number, length: number, position: number) => {
        fake.reads(p, b); fake.onRead?.(); return { bytesRead: e.bytes.copy(b, offset, position, position + length) };
      } }; }),
    mkdtemp: vi.fn(async (prefix: string) => { const p = prefix + "random"; fake.files.set(key(p), { bytes: Buffer.alloc(0), ino: 900n, kind: "dir", mtimeNs: 1n }); return p; }),
    writeFile: vi.fn(async (p: string, b: Buffer) => { fake.copied(p, Buffer.from(b)); fake.files.set(key(p), { bytes: Buffer.from(b), ino: 901n, mtimeNs: 1n }); }),
    rm: vi.fn(async (p: string) => { fake.removed(p); for (const k of fake.files.keys()) if (k.startsWith(key(p))) fake.files.delete(k); }),
  };
});
vi.mock("node:os", async importOriginal => ({ ...await importOriginal<typeof import("node:os")>(),
  homedir: () => resolve(process.env.TEST_TESS_HOME ?? "E:/user home") }));
const root = resolve("D:/project with spaces"), temp = resolve("D:/private-temp");
const sentinel = "MEDIA_SENTINEL_CREDENTIAL_928374";
const fileKey = (p: string) => resolve(p).toLowerCase();
const put = (p: string, bytes = Buffer.from("RIFF fixture"), extra = {}) => fake.files.set(fileKey(p), { bytes, ino: 10n, mtimeNs: 1n, ...extra });
let ctx: { sessionId: string; workingDir: string; signal: AbortSignal; stepIndex: number };
let controller: AbortController, deps: MediaTextConsumerDependencies, prompts: ApprovalRequest[], gate: ApprovalGate;
let answer: (request: ApprovalRequest, index: number) => void | Promise<void>;
const ready = { kind: "ready" as const, path: resolve("D:/models/local.bin"), label: "base" };
function header(vocab: number) {
  const bytes = Buffer.alloc(8);
  bytes.writeUInt32LE(0x67676d6c);
  bytes.writeInt32LE(vocab, 4);
  return bytes;
}
const missing = { kind: "download" as const, path: ready.path, url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/fixture.bin",
  model: { id: "fixture", file: "fixture.bin", sizeMb: 1, sizeBytes: 12, sha256: "a".repeat(64), note: "fixture" } };
const call = (path = "memo.wav") => consumeMediaText(path, ctx, deps);
beforeEach(() => {
  vi.stubEnv("TESSDATA_PREFIX", undefined); vi.useFakeTimers(); vi.clearAllMocks(); fake.run.mockReset(); fake.download.mockReset(); fake.files.clear(); fake.onRead = undefined; fake.windowsPaths = false;
  controller = new AbortController(); ctx = { sessionId: "s", workingDir: root, signal: controller.signal, stepIndex: 0 };
  put(ready.path, header(51865));
  put(join(root, "memo.wav")); put(temp, Buffer.alloc(0), { kind: "dir", ino: 30n }); prompts = [];
  gate = new ApprovalGate({ emit: req => { prompts.push(req); void answer(req, prompts.length); } });
  answer = req => { gate.resolve({ approvalId: req.approvalId, approved: true }); };
  deps = { checkRead: vi.fn(async () => null), readRoots: () => [root], protectedInputs: () => [], approvals: gate,
    maskOutput: value => maskSecrets(value, [{ label: "fixture", value: sentinel }]),
    privateTemp: { path: temp, verify: vi.fn(async () => true) }, resolveModel: vi.fn(() => ready),
    resolveBinaries: () => ({ whisper: resolve("D:/bin/whisper.exe"), ffmpeg: resolve("D:/bin/ffmpeg.exe") }),
    networkAllowed: () => true, allowedDownloadOrigin: url => new URL(url).hostname === "huggingface.co" };
  fake.run.mockImplementation(async (_cmd, args) => { if (args.includes("-i")) put(args.at(-1), Buffer.from("converted"), { ino: 902n });
    return { code: 0, stdout: "ordinary transcript\nsecond line", stderr: "" }; }); fake.download.mockResolvedValue(ready.path);
});
afterEach(() => { vi.unstubAllEnvs(); gate.denyPendingForSession("s", "cleanup"); vi.restoreAllMocks(); vi.useRealTimers(); fake.windowsPaths = false; });
describe("media-text consumer: simulated filesystem, processes, clock and approvals", () => {
  it.each([undefined, "it", "en", "fr", "de", "zh", "ja", "haw", "yue"])("audio exact argv, result and consent %s", async language => {
    if (language === "yue") {
      put(ready.path, header(51866));
      deps.resolveModel = () => ({ ...ready, label: "large-v3-turbo" });
    }
    const file = "sub/nota vocale.ogg";
    put(join(root, file));
    const result = await consumeMediaText(file, ctx, deps, language);
    expect(result.status).toBe("ok");
    expect(fake.run).toHaveBeenCalledTimes(2);
    const wav = fake.run.mock.calls[0]![1].at(-1);
    expect(fake.run.mock.calls[1]![1]).toEqual(["-m", ready.path, "-f", wav, "-l", language ?? "auto", "-nt", "-np"]);
    expect(prompts).toHaveLength(1);
    if (language) {
      expect(result).toMatchObject({ audioLanguage: language });
      expect(prompts[0]!.preview).toContain("Lingua audio " + language);
    } else {
      expect(result).toEqual({ status: "ok", mode: "locale", file, untrusted: true,
        incomplete: false, text: frameUntrustedText("ordinary transcript\nsecond line", "audio locale") });
      expect(prompts[0]!.preview).toBe(join("sub", "nota vocale.ogg") + "\n12 byte\nDurata massima 120 s\ntrascrizione su questo computer, nessun invio al provider");
    }
  });
  it.each(["", "auto", "IT", "xx", "ita", "fra", "fra+eng", "en+fr", "+", "it=", "--model", "--translate",
    "-tr", "-l", "/it", "..\\it", "it\n", "it\u0085", "it\0", sentinel])("audio rejects %j before admission then accepts it", async code => {
    const result = await consumeMediaText("memo.wav", ctx, deps, code);
    expect(result.status).toBe("ask-human");
    expect(result.reason).toContain(code.includes("+") ? "una sola lingua" : code === "ita" || code === "fra" ?
      "per l'audio usa " + code.slice(0, 2) : "Lingua audio non valida");
    expect(JSON.stringify(result)).not.toContain(sentinel);
    expect(prompts).toEqual([]);
    for (const fn of [deps.checkRead, deps.resolveModel, fake.run, fake.download, fake.reads]) expect(fn).not.toHaveBeenCalled();
    expect((await consumeMediaText("memo.wav", ctx, deps, "it")).status).toBe("ok");
  });
  it.each(["tiny.en", "ggml-base.en-q5_1.bin", "SMALL.EN.bin"])("audio English-only %s", async file => {
    const path = join(root, file);
    put(path, header(51864));
    deps.resolveModel = () => ({ ...ready, path, label: path });
    expect(await consumeMediaText("memo.wav", ctx, deps, "it")).toMatchObject({ status: "ask-human", reason: expect.stringContaining("multilingue") });
    expect(fake.run).not.toHaveBeenCalled();
    expect(fake.reads.mock.calls.every(([name]) => name === path)).toBe(true);
    expect((await consumeMediaText("memo.wav", ctx, deps, "en")).status).toBe("ok");
  });
  it.each([true, false])("Italian first use, approve download = %s", async approved => {
    const model = whisperModelById("base")!;
    deps.resolveModel = () => ({ ...missing, model, url: whisperModelUrl(model) });
    answer = req => {
      expect(fake.download).not.toHaveBeenCalled();
      expect(fake.reads).not.toHaveBeenCalled();
      gate.resolve({ approvalId: req.approvalId, approved: req.tool === "media-text.file" || approved });
    };
    const result = await consumeMediaText("memo.wav", ctx, deps, "it");
    expect(prompts.map(req => req.tool)).toEqual(["media-text.file", "media-text.download"]);
    expect(prompts[1]!.preview).toContain(whisperModelUrl(model));
    expect(prompts[1]!.preview).toContain(model.sha256);
    expect(fake.download).toHaveBeenCalledTimes(Number(approved));
    if (approved) {
      expect(result).toMatchObject({ status: "ok", audioLanguage: "it" });
      expect(fake.run.mock.calls.at(-1)![1].slice(-4)).toEqual(["-l", "it", "-nt", "-np"]);
    } else {
      expect(result.status).toBe("ask-human");
      expect(fake.reads).not.toHaveBeenCalled();
      expect(fake.run).not.toHaveBeenCalled();
    }
  });
  it.each(["tiny", "base", "small", "medium", "download", "custom", "replaced"])("rejects yue before consent for %s", async id => {
    const path = resolve("D:/my models/ggml-large-v3-turbo.bin");
    put(path, header(id === "custom" ? 51866 : 51865));
    const model = whisperModelById("base")!;
    deps.resolveModel = () => id === "download" ? { ...missing, model, url: whisperModelUrl(model) }
      : { ...ready, path, label: id === "custom" ? path : id === "replaced" ? "large-v3-turbo" : id };
    expect(await consumeMediaText("memo.wav", ctx, deps, "yue")).toMatchObject({
      status: "ask-human", reason: expect.stringContaining("large-v3-turbo"),
    });
    expect(prompts).toEqual([]);
    expect(fake.download).not.toHaveBeenCalled();
    expect(fake.run).not.toHaveBeenCalled();
    expect(fake.reads.mock.calls.every(([name]) => name === path)).toBe(true);
    put(path, header(51866));
    deps.resolveModel = () => ({ ...ready, path, label: "large-v3-turbo" });
    expect((await consumeMediaText("memo.wav", ctx, deps, "yue")).status).toBe("ok");
  });
  it("checks yue again after consent", async () => {
    deps.resolveModel = () => ({ ...ready, label: "large-v3-turbo" });
    put(ready.path, header(51866));
    answer = req => {
      put(ready.path, header(51865));
      gate.resolve({ approvalId: req.approvalId, approved: true });
    };
    expect((await consumeMediaText("memo.wav", ctx, deps, "yue")).status).toBe("ask-human");
    expect(fake.run).not.toHaveBeenCalled();
  });
  it.each(["renamed", "unreadable", "short", "magic", "unknown"])("custom GGML %s returns to person", async kind => {
    const path = resolve("D:/my models/" + sentinel + ".bin");
    deps.resolveModel = () => ({ ...ready, path, label: path });
    const data = header(kind === "renamed" ? 51864 : kind === "unknown" ? 51867 : 51865);
    if (kind === "magic") data[0] = 0;
    if (kind !== "unreadable") put(path, kind === "short" ? data.subarray(0, 7) : data);
    const result = await consumeMediaText("memo.wav", ctx, deps, "fr");
    expect(result.status).toBe("ask-human");
    expect(JSON.stringify([result, prompts])).not.toContain(sentinel);
    expect(fake.run).not.toHaveBeenCalled();
    expect(fake.reads.mock.calls.every(([name, buffer]) => name === path && buffer.length === 8)).toBe(true);
    put(path, header(51865));
    expect((await consumeMediaText("memo.wav", ctx, deps, "fr")).status).toBe("ok");
    expect(fake.closed).toHaveBeenCalledWith(path);
  });
  it.each(["haw", "ln", "ha", "ba", "sn", "so", "mg", "nn"])("image hint for %s", code => {
    expect(mediaLanguageError("photo.jpg", code)).toBe(code === "nn" ?
      "Per Tesseract usa nor. Per l'audio usa nn." : invalidOcrLanguages);
    expect(mediaLanguageError("photo.jpg", "nor")).toBeUndefined();
    expect(mediaLanguageError("memo.wav", code)).toBeUndefined();
  });
  it.each(["deny", "cancel"])("explicit audio consent %s", async action => {
    answer = req => {
      if (action === "cancel") controller.abort();
      gate.resolve({ approvalId: req.approvalId, approved: false });
    };
    expect((await consumeMediaText("memo.wav", ctx, deps, "it")).status).toBe("ask-human");
    expect(prompts[0]!.preview).toContain("Lingua audio it");
    for (const fn of [fake.run, fake.reads, deps.resolveModel]) expect(fn).not.toHaveBeenCalled();
  });
  it("explicit audio masks result, sidecar, warnings and approval ledger", async () => {
    const path = sentinel + ".wav", ledger: ToolApprovalRecord[] = [], sinks: unknown[] = [];
    put(join(root, path));
    deps.resolveBinaries = () => ({ whisper: "whisper", ffmpeg: null });
    for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation((...values) => { sinks.push(values); });
    answer = req => { sinks.push(approvalRequestPayload(req, gate)); gate.resolve({ approvalId: req.approvalId, approved: true }); };
    fake.run.mockResolvedValueOnce({ code: 0, stdout: sentinel + " ordinary", stderr: sentinel });
    const result = await runWithApprovalLedger(ledger, () => consumeMediaText(path, ctx, deps, "it"));
    expect(result.text).toContain("redacted");
    fake.run.mockRejectedValueOnce(Error(sentinel));
    sinks.push(await consumeMediaText(path, ctx, deps, "it"), result, ledger, prompts);
    expect(JSON.stringify(sinks)).not.toContain(sentinel);
  });
  it("explicit audio checks D drive short paths and rejects an escaping link", async () => {
    windowsFixture();
    put(ready.path, header(51865));
    ctx.workingDir = "D:\\PROJEC~1"; deps.readRoots = () => [ctx.workingDir];
    for (const p of [ctx.workingDir, "D:\\project with spaces"]) {
      put(p, Buffer.alloc(0), { kind: "dir", ino: 19n }); put(join(p, "memo.wav"));
    }
    put("D:\\outside.wav");
    put(join(ctx.workingDir, "link.wav"), Buffer.alloc(0), { kind: "link", target: "D:\\outside.wav" });
    expect((await consumeMediaText("link.wav", ctx, deps, "it")).status).toBe("ask-human");
    expect(fake.reads).not.toHaveBeenCalled();
    expect((await consumeMediaText(".\\memo.wav", ctx, deps, "it")).status).toBe("ok");
  });
  function windowsFixture(): void {
    vi.spyOn(process, "platform", "get").mockReturnValue("win32"); fake.windowsPaths = true; fake.files.clear();
    ctx.workingDir = "D:\\progetto"; deps.readRoots = () => [ctx.workingDir, "D:\\radice2"];
    deps.privateTemp.path = "D:\\private-temp";
    put(join(ctx.workingDir, "memo.wav")); put("D:\\radice2\\a.wav");
    put(deps.privateTemp.path, Buffer.alloc(0), { kind: "dir", ino: 30n });
  }
  it.each([".\\memo.wav", "./memo.wav", "..\\radice2\\a.wav", "cartella con spazi\\nota.wav"])("Windows ordinary relative path accepted: %s", async path => {
    windowsFixture(); put(resolve(ctx.workingDir, path)); expect((await call(path)).status).toBe("ok");
    expect(fake.reads).toHaveBeenCalled(); expect(fake.download).not.toHaveBeenCalled();
  });
  it.each(["memo.wav.", "memo.wav ", "cartella.\\memo.wav"])("Windows ambiguous trailing name refused: %s", async path => {
    windowsFixture(); put(resolve(ctx.workingDir, path)); expect((await call(path)).status).toBe("ask-human");
    expect(deps.checkRead).not.toHaveBeenCalled(); expect(fake.reads).not.toHaveBeenCalled();
  });
  it("Windows parent traversal outside roots is refused by admission", async () => {
    windowsFixture(); put("D:\\fuori\\a.wav"); const result = await call("..\\fuori\\a.wav");
    expect(result.status).toBe("ask-human"); expect(result.reason).toContain("Ammissione"); expect(fake.reads).not.toHaveBeenCalled();
  });
  it.each(["whisper", "ffmpeg"])("missing %s stops before model resolution, download consent and network", async missingBinary => {
    const fetch = vi.spyOn(globalThis, "fetch"); deps.resolveModel = vi.fn(() => missing);
    deps.resolveBinaries = () => ({ whisper: missingBinary === "whisper" ? null : "whisper", ffmpeg: null });
    put(join(root, "recording.mp3")); const result = await call(missingBinary === "whisper" ? "memo.wav" : "recording.mp3");
    expect(result.status).toBe("ask-human"); expect(deps.resolveModel).not.toHaveBeenCalled();
    expect(prompts.filter(req => req.tool === "media-text.download")).toHaveLength(0); expect(fake.download).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled(); expect(fake.reads).not.toHaveBeenCalled();
  });
  it("WAV without ffmpeg still permits an explicitly approved missing model", async () => {
    deps.resolveModel = () => missing; deps.resolveBinaries = () => ({ whisper: "whisper", ffmpeg: null });
    expect((await call()).status).toBe("ok"); expect(fake.download).toHaveBeenCalledTimes(1); expect(fake.run).toHaveBeenCalledTimes(1);
  });
  it("protected input never reaches checkRead or any approval", async () => {
    deps.protectedInputs = () => [join(root, "memo.wav")]; await call();
    expect(deps.checkRead).not.toHaveBeenCalled(); expect(prompts).toEqual([]); expect(fake.reads).not.toHaveBeenCalled();
  });
  it("changed identity is refused before another checkRead after consent", async () => {
    answer = req => { vi.mocked(deps.checkRead).mockClear(); put(join(root, "memo.wav"), Buffer.from("changed"), { ino: 99n });
      gate.resolve({ approvalId: req.approvalId, approved: true }); };
    expect((await call()).status).toBe("ask-human"); expect(deps.checkRead).not.toHaveBeenCalled();
  });
  it("file changed during checkRead is refused before file consent", async () => {
    deps.checkRead = vi.fn(async () => { put(join(root, "memo.wav"), Buffer.from("changed"), { ino: 99n }); return null; });
    expect((await call()).status).toBe("ask-human"); expect(prompts).toEqual([]); expect(deps.checkRead).toHaveBeenCalledTimes(1);
  });
  it("file becoming protected during checkRead causes no second guard or file consent", async () => {
    deps.checkRead = vi.fn(async () => { deps.protectedInputs = () => [join(root, "memo.wav")]; return null; });
    expect((await call()).status).toBe("ask-human"); expect(prompts).toEqual([]); expect(deps.checkRead).toHaveBeenCalledTimes(1);
  });
  it("host temporary alias is canonicalized before privacy attestation", async () => {
    const alias = resolve("D:/TEMP~1"); put(alias, Buffer.alloc(0), { kind: "link", target: temp, ino: 50n }); deps.privateTemp.path = alias;
    expect((await call()).status).toBe("ok"); expect(deps.privateTemp.verify).toHaveBeenCalledWith(temp);
    expect(fake.copied.mock.calls[0]![0]).toContain(temp);
  });
  it("host temporary alias into the project remains refused", async () => {
    const alias = resolve("D:/TEMP~1"); put(alias, Buffer.alloc(0), { kind: "link", target: root, ino: 50n }); deps.privateTemp.path = alias;
    expect((await call()).status).toBe("ask-human"); expect(fake.copied).not.toHaveBeenCalled();
  });
  it("stopped process with inherited pipes never closing still releases the private copy", async () => {
    const child = Object.assign(new EventEmitter(), { pid: 98765, stdout: Object.assign(new EventEmitter(), { destroy: vi.fn() }),
      stderr: Object.assign(new EventEmitter(), { destroy: vi.fn() }), kill: vi.fn() });
    fake.spawn.mockReturnValue(child); fake.execFile.mockImplementation(() => undefined); vi.spyOn(process, "kill").mockReturnValue(true);
    const actual = await vi.importActual<typeof import("./media-text-process.js")>("./media-text-process.js");
    fake.run.mockImplementation(actual.runMediaProcess); deps.resolveBinaries = () => ({ whisper: "whisper", ffmpeg: null });
    let settled = false; const pending = call().then(result => { settled = true; return result; }); await vi.advanceTimersByTimeAsync(0);
    expect(fake.spawn).toHaveBeenCalledTimes(1); controller.abort(); await vi.advanceTimersByTimeAsync(6001);
    expect(settled).toBe(true); expect((await pending).text).toBeUndefined();
    expect(child.stdout.destroy).toHaveBeenCalledTimes(1); expect(child.stderr.destroy).toHaveBeenCalledTimes(1); expect(fake.removed).toHaveBeenCalledTimes(1);
  });
  it.each(["memo.wav", "assets/sub/memo.wav", "音声 con spazi.wav"])("normal WAV accepted: %s; installed model makes zero downloads", async path => {
    put(join(root, path)); const result = await call(path);
    expect(result).toMatchObject({ status: "ok", mode: "locale", untrusted: true, file: path, incomplete: false });
    expect(result.text).toContain("ordinary transcript"); expect(fake.download).not.toHaveBeenCalled();
    expect(fake.run).toHaveBeenCalledTimes(2); expect(fake.copied).toHaveBeenCalledTimes(1); expect(fake.removed).toHaveBeenCalledTimes(1);
    expect(fake.run.mock.calls[0]![1]).not.toContain(join(root, path)); expect(fake.closed).toHaveBeenCalledTimes(1);
  });
  it("normal internal symlink accepted; guards see both names", async () => {
    put(join(root, "alias.wav"), Buffer.alloc(0), { kind: "link", target: join(root, "memo.wav"), ino: 11n });
    expect((await call("alias.wav")).status).toBe("ok");
    expect(deps.checkRead).toHaveBeenCalledWith("os.fs.read", { path: join(root, "alias.wav") }, ctx);
    expect(deps.checkRead).toHaveBeenCalledWith("os.fs.read", { path: join(root, "memo.wav") }, ctx);
  });
  it.each([["wav", "wav"], ["mp3", "mp3"], ["m4a", "mov"], ["aac", "aac"], ["ogg", "ogg"], ["oga", "ogg"], ["opus", "ogg"],
    ["flac", "flac"], ["webm", "matroska"], ["mp4", "mov"], ["mov", "mov"], ["mkv", "matroska"], ["wma", "asf"], ["amr", "amr"]])("normal .%s uses fixed %s demuxer and file-only protocol", async (extension, demuxer) => {
    put(join(root, `normal.${extension}`)); expect((await call(`normal.${extension}`)).status).toBe("ok");
    const args = fake.run.mock.calls[0]![1] as string[];
    expect(args.slice(args.indexOf("-protocol_whitelist"), args.indexOf("-protocol_whitelist") + 2)).toEqual(["-protocol_whitelist", "file"]);
    expect(args.slice(args.indexOf("-f"), args.indexOf("-f") + 2)).toEqual(["-f", demuxer]);
    expect(args.indexOf("-f")).toBeLessThan(args.indexOf("-i"));
    expect(fake.run.mock.calls[0]![2].cwd).toContain("media-request-");
    if (demuxer === "mov") {
      expect(args.slice(args.indexOf("-enable_drefs"), args.indexOf("-enable_drefs") + 2)).toEqual(["-enable_drefs", "0"]);
      expect(args.slice(args.indexOf("-use_absolute_path"), args.indexOf("-use_absolute_path") + 2)).toEqual(["-use_absolute_path", "0"]);
    }
  });
  it("synchronous masking past the total deadline cannot publish a transcript", async () => {
    const now = vi.spyOn(performance, "now").mockReturnValue(0);
    deps.maskOutput = value => { if (value.includes("ordinary transcript")) now.mockReturnValue(120001); return value; };
    const result = await call(); expect(result.status).toBe("ask-human"); expect(result.text).toBeUndefined();
  });
  it("normal relative path on a different drive accepted", async () => {
    ctx.workingDir = resolve("E:/project"); deps.readRoots = () => [ctx.workingDir]; put(join(ctx.workingDir, "memo.wav")); expect((await call()).status).toBe("ok");
  });
  it("normal Windows 8.3 project alias accepted after native expansion (simulated)", async () => {
    ctx.workingDir = resolve("D:/PROJEC~1"); deps.readRoots = () => [ctx.workingDir]; put(join(ctx.workingDir, "memo.wav")); expect((await call()).status).toBe("ok");
  });
  it.each(["checkRead", "readRoots", "protectedInputs", "approvals", "maskOutput", "privateTemp", "resolveModel", "resolveBinaries", "networkAllowed", "allowedDownloadOrigin"])("missing %s capability asks before reading", async key => {
    delete (deps as unknown as Record<string, unknown>)[key]; expect((await call()).status).toBe("ask-human"); expect(fake.reads).not.toHaveBeenCalled(); expect(fake.run).not.toHaveBeenCalled();
  });
  it("outside scope asks for a scoped file", async () => { put(resolve(root, "../outside.wav")); expect((await call("../outside.wav")).status).toBe("ask-human"); expect(fake.reads).not.toHaveBeenCalled(); });
  it("absolute input asks for a project-relative choice", async () => { expect((await call(join(root, "memo.wav"))).status).toBe("ask-human"); expect(fake.reads).not.toHaveBeenCalled(); });
  it("protected lexical input refused before consent and bytes", async () => {
    deps.protectedInputs = () => [join(root, "memo.wav")]; expect((await call()).status).toBe("ask-human"); expect(prompts).toHaveLength(0); expect(fake.reads).not.toHaveBeenCalled();
  });
  it("protected real destination through internal link refused", async () => {
    put(join(root, "alias.wav"), Buffer.alloc(0), { kind: "link", target: join(root, "memo.wav"), ino: 11n });
    deps.protectedInputs = () => [join(root, "memo.wav")]; expect((await call("alias.wav")).status).toBe("ask-human"); expect(fake.reads).not.toHaveBeenCalled();
  });
  it("unverifiable protected path asks the human", async () => { deps.protectedInputs = () => ["relative-protected.wav"]; expect((await call()).status).toBe("ask-human"); expect(fake.reads).not.toHaveBeenCalled(); });
  it("read guard refusal is not echoed and starts no processes", async () => {
    deps.checkRead = vi.fn(async () => { throw new Error(sentinel); }); const result = await call(); expect(result.status).toBe("ask-human"); expect(JSON.stringify(result)).not.toContain(sentinel); expect(fake.reads).not.toHaveBeenCalled();
  });
  it("symlink escaping roots refused", async () => {
    const outside = resolve("D:/elsewhere/audio.wav"); put(outside); put(join(root, "memo.wav"), Buffer.alloc(0), { kind: "link", target: outside });
    expect((await call()).status).toBe("ask-human"); expect(fake.reads).not.toHaveBeenCalled();
  });
  it("parent directory replaced during consent refused", async () => {
    answer = req => { put(root, Buffer.alloc(0), { kind: "dir", ino: 999n }); gate.resolve({ approvalId: req.approvalId, approved: true }); };
    expect((await call()).status).toBe("ask-human"); expect(fake.reads).not.toHaveBeenCalled();
  });
  it.each(["dir", "fifo"])("nonregular %s refused before open", async kind => {
    put(join(root, "memo.wav"), Buffer.alloc(0), { kind }); expect((await call()).status).toBe("ask-human"); expect(fake.opened).not.toHaveBeenCalled();
  });
  it.each(["size", "ino", "mtimeNs"])("file %s changes while consent pending", async field => {
    answer = req => { put(join(root, "memo.wav"), Buffer.from("RIFF fixture"), { [field]: 999n }); gate.resolve({ approvalId: req.approvalId, approved: true }); };
    expect((await call()).status).toBe("ask-human"); expect(fake.reads).not.toHaveBeenCalled(); expect(fake.run).not.toHaveBeenCalled();
  });
  it("growth during descriptor read discards bytes and closes handle", async () => {
    fake.onRead = () => { fake.files.get(fileKey(join(root, "memo.wav")))!.size = 99n; }; expect((await call()).status).toBe("ask-human"); expect(fake.run).not.toHaveBeenCalled(); expect(fake.closed).toHaveBeenCalledTimes(1);
  });
  it("replacement during descriptor read discarded", async () => {
    fake.onRead = () => { put(join(root, "memo.wav"), Buffer.from("replaced"), { ino: 999n }); }; expect((await call()).status).toBe("ask-human"); expect(fake.run).not.toHaveBeenCalled();
  });
  it("image without OCR capability asks without vision, reads or processes", async () => {
    const result = await call("scan.png"); expect(result.reason).toContain("Tesseract"); expect(fake.reads).not.toHaveBeenCalled(); expect(fake.run).not.toHaveBeenCalled();
  });
  it("audio above 25 MiB asks for shorter input", async () => {
    put(join(root, "memo.wav"), Buffer.alloc(0), { size: 25n * 1024n * 1024n + 1n }); expect((await call()).status).toBe("ask-human"); expect(prompts).toHaveLength(0); expect(fake.reads).not.toHaveBeenCalled();
  });
  it("normal exact 25 MiB metadata admitted for consent", async () => {
    put(join(root, "memo.wav"), Buffer.alloc(0), { size: 25n * 1024n * 1024n }); answer = req => { gate.resolve({ approvalId: req.approvalId, approved: false }); }; await call(); expect(prompts).toHaveLength(1);
  });
  it("normal exact 25 MiB bytes are read and accepted", async () => {
    put(join(root, "memo.wav"), Buffer.alloc(25 * 1024 * 1024)); expect((await call()).status).toBe("ok");
    expect(fake.copied.mock.calls[0]![1].length).toBe(25 * 1024 * 1024);
  });
  it("unknown file identity asks the human before opening", async () => {
    put(join(root, "memo.wav"), Buffer.from("RIFF fixture"), { ino: 0n }); expect((await call()).status).toBe("ask-human"); expect(fake.opened).not.toHaveBeenCalled();
  });
  it("file consent shows relative path, bytes, 120 s and local destination; one shot", async () => {
    await call(); expect(prompts[0]).toMatchObject({ oneShot: true }); expect(prompts[0]!.preview).toContain("memo.wav"); expect(prompts[0]!.preview).toContain("12 byte");
    expect(prompts[0]!.preview).toContain("120 s"); expect(prompts[0]!.preview).toContain("trascrizione su questo computer, nessun invio al provider"); await call(); expect(prompts).toHaveLength(2);
  });
  it("file denial has zero reads and processes", async () => {
    answer = req => { gate.resolve({ approvalId: req.approvalId, approved: false }); }; await call(); expect(fake.reads).not.toHaveBeenCalled(); expect(fake.run).not.toHaveBeenCalled();
  });
  it.each(["ammissione", "consenso", "elaborazione", "download"])("fixed stop reason identifies %s and offers human recovery", async phase => {
    if (phase === "ammissione") deps.checkRead = vi.fn(async () => { throw new Error(sentinel); });
    if (phase === "consenso") answer = req => { gate.resolve({ approvalId: req.approvalId, approved: false }); };
    if (phase === "elaborazione") fake.run.mockResolvedValue({ code: 1, stdout: "", stderr: sentinel });
    if (phase === "download") { deps.resolveModel = () => missing; fake.download.mockRejectedValue(new Error(sentinel)); }
    const result = await call(); expect(result.status).toBe("ask-human"); expect(result.reason?.toLowerCase()).toContain(phase); expect(JSON.stringify(result)).not.toContain(sentinel);
  });
  it("a different ordinary file remains available after denial", async () => {
    answer = req => { gate.resolve({ approvalId: req.approvalId, approved: false }); }; await call();
    put(join(root, "another.wav")); answer = req => { gate.resolve({ approvalId: req.approvalId, approved: true }); };
    expect((await call("another.wav")).status).toBe("ok");
  });
  it("changed file during download consent has zero audio reads", async () => {
    deps.resolveModel = () => missing; answer = (req, index) => {
      if (index === 2) put(join(root, "memo.wav"), Buffer.from("changed"), { ino: 77n }); gate.resolve({ approvalId: req.approvalId, approved: true }); };
    expect((await call()).status).toBe("ask-human"); expect(fake.reads).not.toHaveBeenCalled(); expect(fake.download).not.toHaveBeenCalled();
  });
  it("consent expires after five minutes with zero reads", async () => {
    answer = () => {}; const result = call(); await vi.advanceTimersByTimeAsync(300_001); expect((await result).status).toBe("ask-human"); expect(fake.reads).not.toHaveBeenCalled(); expect(gate.pendingCount()).toBe(0);
  });
  it.each(["before", "file-consent", "download-consent"])("cancel at %s: zero reads and processes", async phase => {
    if (phase === "before") controller.abort(); else { if (phase === "download-consent") deps.resolveModel = () => missing;
      answer = (req, index) => { if (index === (phase === "file-consent" ? 1 : 2)) controller.abort(); else gate.resolve({ approvalId: req.approvalId, approved: true }); }; }
    expect((await call()).status).toBe("ask-human"); expect(fake.reads).not.toHaveBeenCalled(); expect(fake.run).not.toHaveBeenCalled();
  });
  it("missing model requires separate download consent with origin, size, hash", async () => {
    deps.resolveModel = () => missing; answer = req => { expect(fake.reads).not.toHaveBeenCalled(); expect(fake.download).not.toHaveBeenCalled(); gate.resolve({ approvalId: req.approvalId, approved: true }); };
    expect((await call()).status).toBe("ok"); expect(prompts).toHaveLength(2); expect(prompts[1]!.preview).toContain(missing.url); expect(prompts[1]!.preview).toContain(missing.model.sha256); expect(prompts[1]!.preview).toContain("12 byte"); expect(fake.download).toHaveBeenCalledTimes(1);
  });
  it("file and download still reach the person at level 5 with a smart reviewer and existing grants", async () => {
    const review = vi.fn(async () => { throw Error("Smart review must not be used for one-shot consent"); });
    gate.setLevel(1);
    answer = req => { gate.resolve({ approvalId: req.approvalId, approved: true, grant: "category" }); };
    await gate.request({ sessionId: ctx.sessionId, tool: "os.shell.run", category: "shell", reason: "existing grant" }, { requireExplicitDecision: false });
    expect(gate.sessionGrants(ctx.sessionId).categories).toContain("shell");
    gate.setRiskReviewer({ enabled: () => true, review });
    prompts.length = 0;
    gate.readScopeGrants.widen(ctx.sessionId, root);
    gate.setLevel(5);
    deps.resolveModel = () => missing;
    expect((await call()).status).toBe("ok");
    expect(prompts.map(p => [p.tool, p.oneShot])).toEqual([["media-text.file", true], ["media-text.download", true]]);
    expect(review).not.toHaveBeenCalled();
  });
  it("download denial consumes no audio bytes and never downloads", async () => {
    deps.resolveModel = () => missing; answer = (req, index) => { gate.resolve({ approvalId: req.approvalId, approved: index === 1 }); }; expect((await call()).status).toBe("ask-human"); expect(fake.download).not.toHaveBeenCalled(); expect(fake.reads).not.toHaveBeenCalled();
  });
  it.each(["offline", "origin", "too-large"])("model %s asks to select an installed model", async why => {
    deps.resolveModel = () => why === "too-large" ? { ...missing, model: { ...missing.model, sizeBytes: 512 * 1024 * 1024 + 1 } } : missing;
    if (why === "offline") deps.networkAllowed = () => false; if (why === "origin") deps.allowedDownloadOrigin = () => false;
    expect((await call()).status).toBe("ask-human"); expect(fake.download).not.toHaveBeenCalled(); expect(fake.reads).not.toHaveBeenCalled();
  });
  it.each(["hash", "oversize", "timeout"])("download %s error returns fixed recovery with cleanup", async why => {
    deps.resolveModel = () => missing; fake.download.mockRejectedValue(new Error(why + sentinel)); const result = await call(); expect(result.status).toBe("ask-human"); expect(JSON.stringify(result)).not.toContain(sentinel); expect(fake.run).not.toHaveBeenCalled(); expect(fake.removed).toHaveBeenCalled();
  });
  it("120 seconds total aborts the process and withholds its late answer", async () => {
    fake.run.mockImplementationOnce((_cmd, _args, options) => new Promise(resolve => { options.signal.addEventListener("abort", () => resolve({ code: 0, stdout: sentinel, stderr: "" })); }));
    const pending = call(); await vi.advanceTimersByTimeAsync(120_001); const result = await pending; expect(result).toMatchObject({ status: "ask-human", incomplete: true }); expect(result.text).toBeUndefined(); expect(fake.run.mock.calls[0]![2].signal.aborted).toBe(true); expect(fake.removed).toHaveBeenCalled();
  });
  it("late response after cancellation never published", async () => {
    fake.run.mockImplementationOnce(async () => { controller.abort(); return { code: 0, stdout: sentinel, stderr: sentinel }; }); const result = await call(); expect(result.status).toBe("ask-human"); expect(result.text).toBeUndefined(); expect(JSON.stringify(result)).not.toContain(sentinel); expect(fake.removed).toHaveBeenCalled();
  });
  it("16 KiB UTF-8 includes untrusted frame and retains whole lines", async () => {
    deps.resolveBinaries = () => ({ whisper: "whisper", ffmpeg: null });
    fake.run.mockResolvedValue({ code: 0, stdout: Array(500).fill("音声 ordinary line ".repeat(4)).join("\n"), stderr: "" }); const result = await call(); expect(result).toMatchObject({ status: "ask-human", incomplete: true }); expect(Buffer.byteLength(result.text!)).toBeLessThanOrEqual(16384); expect(result.text).toContain("END UNTRUSTED"); expect(result.text).not.toContain("…"); expect(result.reason).toContain("corto");
  });
  it("sentinel in transcript, filename and engine failure absent from results and approval observers", async () => {
    deps.resolveBinaries = () => ({ whisper: "whisper", ffmpeg: null });
    const path = sentinel + ".wav"; put(join(root, path)); fake.run.mockResolvedValue({ code: 0, stdout: sentinel + "\nnormal", stderr: sentinel }); expect(JSON.stringify(await call(path))).not.toContain(sentinel); expect(JSON.stringify(prompts)).not.toContain(sentinel);
    fake.run.mockRejectedValue(new Error(sentinel)); expect(JSON.stringify(await call())).not.toContain(sentinel); expect(fake.removed).toHaveBeenCalledTimes(2);
  });
  it("read guard approvals, actual sidecar payload, pending getters, ledger and simulated trace/history/log sinks mask the sentinel", async () => {
    const path = `${sentinel}.wav`; put(join(root, path)); const sinks: unknown[] = [], observed: unknown[] = [], ledger: ToolApprovalRecord[] = [];
    answer = req => { const pending = gate.pendingRequest(req.approvalId); expect(pending).not.toBeNull(); sinks.push(approvalRequestPayload(req, gate), pending);
      queueMicrotask(() => { gate.resolve({ approvalId: req.approvalId, approved: true }); }); };
    gate.setPendingObserver({ opened: req => { observed.push(req); }, closed: () => {} });
    vi.spyOn(console, "warn").mockImplementation((...values) => { sinks.push(values); });
    vi.spyOn(console, "error").mockImplementation((...values) => { sinks.push(values); });
    deps.checkRead = async (_tool, args, context) => {
      await requireApproval({ approvals: gate, approvalRequired: true }, { sessionId: context.sessionId, tool: "os.fs.read", category: "other",
        reason: String(args.path), preview: String(args.path), askEveryLevel: true }, context.signal, true); return null;
    };
    const result = await runWithApprovalLedger(ledger, () => call(path)); expect(result.status).toBe("ok");
    expect(observed.length).toBeGreaterThan(0); sinks.push(result, ledger, prompts, observed); expect(JSON.stringify(sinks)).not.toContain(sentinel);
    expect(prompts.filter(req => req.tool === "media-text.file")).toHaveLength(1);
  });
  it("unverified private folder asks without copying or running", async () => {
    deps.privateTemp.verify = async () => false; expect((await call()).status).toBe("ask-human"); expect(fake.copied).not.toHaveBeenCalled(); expect(fake.run).not.toHaveBeenCalled();
  });
  it("hardlink provenance cannot be checked without indexing: asks for a regular private copy", async () => {
    put(join(root, "memo.wav"), Buffer.from("RIFF fixture"), { nlink: 2n }); expect((await call()).status).toBe("ask-human"); expect(fake.reads).not.toHaveBeenCalled();
  });
  it("normal audio with unrelated protected file is accepted", async () => {
    put(join(root, "protected.txt"), Buffer.from("private"), { ino: 99n }); deps.protectedInputs = () => [join(root, "protected.txt")]; expect((await call()).status).toBe("ok");
  });
  it.each(["read", "copy", "convert", "transcribe", "download"])("cancel during %s cleans private copy and never publishes text", async phase => {
    if (phase === "read") fake.onRead = () => controller.abort();
    if (phase === "copy") fake.copied.mockImplementationOnce(() => controller.abort());
    if (phase === "download") { deps.resolveModel = () => missing; fake.download.mockImplementationOnce(async () => { controller.abort(); return ready.path; }); }
    if (phase === "convert") fake.run.mockImplementationOnce(async () => { controller.abort(); return { code: 0, stdout: sentinel, stderr: "" }; });
    if (phase === "transcribe") fake.run.mockImplementationOnce(async (_cmd, args) => { put(args.at(-1)); return { code: 0, stdout: "", stderr: "" }; }).mockImplementationOnce(async () => { controller.abort(); return { code: 0, stdout: sentinel, stderr: "" }; });
    const result = await call(); expect(result.status).toBe("ask-human"); expect(result.text).toBeUndefined(); expect(fake.removed).toHaveBeenCalled();
    if (["read", "copy", "download"].includes(phase)) expect(fake.run).not.toHaveBeenCalled();
  });
  it("private copy removed on conversion error", async () => {
    fake.run.mockResolvedValue({ code: 1, stdout: sentinel, stderr: sentinel }); const result = await call(); expect(result.status).toBe("ask-human"); expect(fake.removed).toHaveBeenCalledTimes(1); expect(JSON.stringify(result)).not.toContain(sentinel);
  });
  it("conversion reaching its byte ceiling asks for shorter audio", async () => {
    fake.run.mockImplementationOnce(async (_cmd, args) => { put(args.at(-1), Buffer.alloc(0), { size: 25n * 1024n * 1024n }); return { code: 0, stdout: "", stderr: "" }; });
    expect((await call()).status).toBe("ask-human"); expect(fake.run).toHaveBeenCalledTimes(1); expect(fake.removed).toHaveBeenCalled();
  });
  it("both processes share the single total deadline", async () => {
    fake.run.mockImplementationOnce(async (_cmd, args) => { await new Promise(resolve => setTimeout(resolve, 119000)); put(args.at(-1)); return { code: 0, stdout: "", stderr: "" }; });
    fake.run.mockImplementationOnce((_cmd, _args, options) => new Promise(resolve => {
      options.signal.addEventListener("abort", () => resolve({ code: 0, stdout: sentinel, stderr: "" })); }));
    const pending = call(); await vi.advanceTimersByTimeAsync(0); await vi.advanceTimersByTimeAsync(119000);
    expect(fake.run).toHaveBeenCalledTimes(2); await vi.advanceTimersByTimeAsync(1001); const result = await pending;
    expect(result.status).toBe("ask-human"); expect(result.text).toBeUndefined(); expect(fake.run.mock.calls[0]![2].signal).toBe(fake.run.mock.calls[1]![2].signal);
  });
  it("normal WAV works without ffmpeg; unsupported conversion returns to human", async () => {
    deps.resolveBinaries = () => ({ whisper: "whisper", ffmpeg: null }); expect((await call()).status).toBe("ok"); put(join(root, "memo.mp3")); expect((await call("memo.mp3")).status).toBe("ask-human");
  });
});

// Structural fixtures only. No native decoder, installed program or network.
function chunk(type: string, data = Buffer.alloc(0)) {
  const b = Buffer.alloc(12 + data.length);
  b.writeUInt32BE(data.length); b.write(type, 4); data.copy(b, 8);
  b.writeUInt32BE(crc32(b.subarray(4, -4)), b.length - 4);
  return b;
}
function png(w = 800, h = 600, extra = Buffer.alloc(0)) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w); header.writeUInt32BE(h, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", header), extra,
    chunk("IDAT", Buffer.from([1, 2])), chunk("IEND")]);
}
function jpeg(w = 800, h = 600, progressive = false) {
  const b = Buffer.from("ffd8ffc0000b080000000001011100ffda0008010100003f0001ffd9", "hex");
  b.writeUInt16BE(h, 7); b.writeUInt16BE(w, 9);
  if (progressive) b[3] = 0xc2;
  return b;
}

it.each(["\u202a","\u202e","\u2066","\u2069","\u061c","\u200e","\u200f","\u200b","\u200d","\u2060","\ufeff","\x01","\x7f","\x85"])("refuses deceptive components %j", async mark => {
  for (const ext of ["png", "wav"]) {
    const path = sentinel + mark + "/memo." + ext;
    put(join(root, path));
    const result = await call(path);
    expect(result).toMatchObject({ status: "ask-human", reason: "Nome non verificabile. Scegli un file senza caratteri di controllo o invisibili." });
    expect(JSON.stringify(result)).not.toContain(sentinel);
    expect(deps.checkRead).not.toHaveBeenCalled();
    expect(prompts).toEqual([]);
  }
});
it.each(["fattura\u202Egnp.exe", "a\u200db.png", "a\u200bb.png", "\u200d.png", "1\u200d2.png"])("rejects misleading name %j", async path => {
  expect((await call(path)).reason).toContain("Nome non verificabile");
  expect(prompts).toEqual([]);
});
it("ordinary multilingual and composed emoji audio", async () => {
  const path = "sub/عربي שלום 日本 città 👩🏽‍💻.wav";
  put(join(root, path));
  expect((await call(path)).status).toBe("ok");
});
describe("OCR simulated", () => {

  it("reports 10 MiB even on descriptor readmission after inventory", async () => {
    fake.run.mockImplementationOnce(async () => {
      fake.files.get(fileKey(join(root, "scan.png")))!.size = 11n * 1024n * 1024n;
      return success("eng");
    });
    expect((await consumeMediaText("scan.png", ctx, deps, "eng")).reason).toContain("10 MiB");
    expect(fake.opened).not.toHaveBeenCalled();
  });
  const dir = (path: string) => put(path, Buffer.alloc(0), { kind: "dir", ino: 42n });
  const data = resolve("E:/user data/tessdata");
  const env = () => fake.run.mock.calls.map(([, , options]) => options.env.TESSDATA_PREFIX);
  const home = resolve("E:/user home");
  it.each(["", "   ", "\t "])("treats a blank prefix as absent %j", async path => {
    vi.stubEnv("TESSDATA_PREFIX", path);
    const result = await call("scan.png");
    expect(result.status).toBe("ok");
    expect(result.reason).toBeUndefined();
    expect(prompts[0]!.preview).not.toContain("cartella dati personalizzata");
    expect(env()).toEqual([undefined, undefined]);
  });
  it.each(["raw", "canonical", "child", "system"])("checks home ancestry %s away from project", async mode => {
    const parent = process.platform === "win32" ? "C:/Users" : "/home";
    const user = join(parent, "ordinary");
    vi.stubEnv("TEST_TESS_HOME", user);
    dir(user); dir(parent);
    const path = mode === "canonical" ? data : mode === "child" ? join(user, "tessdata") :
      mode === "system" ? (process.platform === "win32" ? "C:/Program Files/Tesseract-OCR/tessdata" : "/usr/share/tesseract-ocr/5/tessdata") : parent;
    if (mode === "canonical") put(path, Buffer.alloc(0), { kind: "link", target: parent }); else dir(path);
    vi.stubEnv("TESSDATA_PREFIX", path);
    const result = await call("scan.png");
    vi.stubEnv("TEST_TESS_HOME", undefined);
    expect(result.status).toBe("ok");
    const expected = ["child", "system"].includes(mode) ? resolve(path) : undefined;
    expect(env()).toEqual([expected, expected]);
  });
  it.each(["home", "home alias", "root", "project", "project alias", "state", "input", "raw input"])("ignores broad prefix %s", async kind => {
    const parent = resolve("D:/project with spaces"), folder = join(parent, "sub project");
    ctx.workingDir = folder;
    put(join(folder, "scan.png"), png());
    let path = data;
    if (kind === "home") path = home;
    if (kind === "root") path = resolve(process.platform === "win32" ? "C:/" : "/");
    if (kind === "project") path = parent;
    if (kind === "state") { deps.privateTemp.path = join(data, "state"); dir(deps.privateTemp.path); }
    if (kind.endsWith("input")) deps.protectedInputs = () => [join(data, sentinel)];
    dir(path);
    if (kind.endsWith("alias") || kind === "raw input") {
      const target = kind === "project alias" ? parent : kind === "home alias" ? resolve("E:/real home") : resolve("E:/elsewhere");
      if (kind === "home alias") put(home, Buffer.alloc(0), { kind: "link", target });
      dir(target); put(path, Buffer.alloc(0), { kind: "link", target });
    }
    vi.stubEnv("TESSDATA_PREFIX", path);
    const result = await call("scan.png");
    expect(result.status).toBe("ok");
    expect(result.reason).toContain("TESSDATA_PREFIX ignorata");
    expect(env()).toEqual([undefined, undefined]);
    expect(JSON.stringify([result, prompts])).not.toContain(sentinel);
  });
  it.each(["project", "state", "protected", "dangling", "default ita", "default eng"])("stops before inventory for %s traineddata", async kind => {
    dir(data); vi.stubEnv("TESSDATA_PREFIX", data);
    const target = join(kind === "project" ? root : kind === "state" ? temp : resolve("E:/personal"), sentinel);
    if (kind !== "dangling") put(target, Buffer.alloc(0), { ino: 90n });
    if (kind === "protected" || kind.startsWith("default")) deps.protectedInputs = () => [target];
    const code = kind === "default ita" ? "ita" : "eng";
    put(join(data, code + ".traineddata"), Buffer.alloc(0), { kind: "link", target });
    const result = await consumeMediaText("scan.png", ctx, deps, kind.startsWith("default") ? undefined : "fra+eng");
    expect(result.status).toBe("ask-human");
    expect(fake.run).not.toHaveBeenCalled();
    expect(JSON.stringify([result, prompts, prompts.map(p => approvalRequestPayload(p, gate))])).not.toContain(sentinel);
  });
  it("allows an external link and leaves unrequested traineddata alone", async () => {
    dir(data); vi.stubEnv("TESSDATA_PREFIX", data);
    const target = resolve("E:/shared data/english");
    put(target);
    put(join(data, "eng.traineddata"), Buffer.alloc(0), { kind: "link", target });
    put(join(data, "ita.traineddata"), Buffer.alloc(0), { kind: "link", target: join(root, "scan.png") });
    expect((await consumeMediaText("scan.png", ctx, deps, "eng")).status).toBe("ok");
    expect(env()).toEqual([data, data]);
    const { lstat } = await import("node:fs/promises");
    expect(lstat).not.toHaveBeenCalledWith(join(data, "ita.traineddata"));
  });
  it.each([join(home, "tessdata"), resolve("/usr/share/tesseract-ocr/5/tessdata")])("allows narrow data %s", async path => {
    dir(path); vi.stubEnv("TESSDATA_PREFIX", path);
    expect((await call("scan.png")).status).toBe("ok");
    expect(env()).toEqual([path, path]);
  });
  it.each([data, resolve("E:/USERDA~1/TESSDA~1"), resolve("D:/linked data")])("uses canonical data %s", async path => {
    dir(data);
    if (path !== data) put(path, Buffer.alloc(0), { kind: "link", target: data });
    vi.stubEnv("TESSDATA_PREFIX", path);
    expect((await call("scan.png")).status).toBe("ok");
    expect(env()).toEqual([data, data]);
    expect(prompts[0]!.preview).toContain("cartella dati personalizzata");
    expect(JSON.stringify(prompts)).not.toContain(path);
  });
  it.each(["relative", "project", "link", "state", "protected", "file", "missing", "control", "unc", "device"])("ignores unsafe data %s", async kind => {
    const project = join(root, sentinel), protectedPath = resolve("D:/protected");
    dir(project); dir(protectedPath); deps.protectedInputs = () => [protectedPath];
    let path = resolve("E:/" + sentinel);
    if (kind === "relative") path = sentinel;
    if (kind === "project") path = project;
    if (kind === "state") path = temp;
    if (kind === "protected") path = protectedPath;
    if (kind === "file") put(path);
    if (kind === "link") put(path, Buffer.alloc(0), { kind: "link", target: project });
    if (kind === "control") { path += "\x85"; dir(path); }
    if (kind === "unc" || kind === "device") { path = kind === "unc" ? "//host/share" : "\\\\?\\D:\\data"; dir(path); }
    vi.stubEnv("TESSDATA_PREFIX", path);
    const result = await call("scan.png");
    expect(result.status).toBe("ok");
    expect(result.reason).toMatch(/TESSDATA_PREFIX ignorata: .+/);
    expect(env()).toEqual([undefined, undefined]);
    expect(JSON.stringify([result, prompts])).not.toContain(sentinel);
  });
  it("never probes a prefix before consent", async () => {
    const { realpath } = await import("node:fs/promises");
    vi.stubEnv("TESSDATA_PREFIX", data);
    answer = req => { gate.resolve({ approvalId: req.approvalId, approved: false }); };
    expect((await call("scan.png")).status).toBe("ask-human");
    expect(realpath).not.toHaveBeenCalledWith(data);
    expect(fake.run).not.toHaveBeenCalled();
  });
  const bin = resolve("D:/installed/tesseract.exe");
  const success = (stdout: string) => ({ code: 0, stdout, stderr: "" });
  const inventory = (langs: string) => fake.run.mockResolvedValueOnce(success("List of available languages:\n" + langs));
  beforeEach(() => {
    deps.resolveTesseract = vi.fn(() => bin);
    deps.resolveBinaries = vi.fn(() => ({ whisper: null, ffmpeg: null }));
    deps.networkAllowed = vi.fn(() => false);
    vi.spyOn(globalThis, "fetch").mockRejectedValue(Error("forbidden"));
    put(join(root, "scan.png"), png());
    fake.run.mockImplementation(async (_cmd, args) => success(args.includes("--list-langs") ? "eng\nosd\nita\n" : "ordinary words"));
  });
  afterEach(() => {
    expect(deps.resolveBinaries).not.toHaveBeenCalled();
    expect(deps.resolveModel).not.toHaveBeenCalled();
    expect(deps.networkAllowed).not.toHaveBeenCalled();
    expect(fake.download).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(prompts.some(p => p.tool === "media-text.download")).toBe(false);
  });
  it.each(["نامه‌ها.png", "मैं‌ने.jpg", "🏳‍🌈.png", "👨‍👩‍👧‍👦.png", "🏳️‍🌈.png", "🐈‍🦄.jpg", "👩‍🏽.png", "fattura.png", "ab.png", "scan.png", "sub/日本 città & $(echo).PNG", "scan.jpeg", "sub/a & b.JPG", "sub/عربي שלום 👨‍👩‍👧‍👦.png"])("accepts %s using private argv and one local consent", async path => {
    const bytes = /png$/i.test(path) ? png() : jpeg(800, 600, path.endsWith("JPG"));
    put(join(root, path), bytes);
    const result = await call(path);
    expect(result).toMatchObject({ status: "ok", file: path, mode: "locale", untrusted: true,
      image: { width: 800, height: 600, languages: "ita+eng" } });
    expect(result.text).toContain("ordinary words");
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toMatchObject({ oneShot: true, tool: "media-text.file" });
    const preview = prompts[0]!.preview!;
    expect(preview.replaceAll("\\", "/")).toContain(path);
    for (const word of [bytes.length + " byte", "30 s", "ita", "eng", "8192", "testo estratto su questo computer, nessun invio al provider"]) expect(preview).toContain(word);
    expect(fake.run).toHaveBeenCalledTimes(2);
    expect(fake.run.mock.calls[0]![1]).toEqual(["--list-langs"]);
    const copy = fake.copied.mock.calls[0]![0];
    expect(copy).toContain(temp);
    expect(fake.copied.mock.calls[0]![1]).toEqual(bytes);
    expect(fake.run.mock.calls[1]!.slice(0, 2)).toEqual([bin, [copy, "stdout", "-l", "ita+eng"]]);
    for (const [, , options] of fake.run.mock.calls) {
      expect(options.cwd).toContain("media-request-");
      expect(options.timeoutMs).toBeLessThanOrEqual(30000);
      expect(options.requireLanguages).toBe(true);
      expect(options.env).toBeDefined();
      expect(Object.keys(options.env).filter(key => !["SystemRoot", "OMP_THREAD_LIMIT", "LANG"].includes(key))).toEqual([]);
    }
    expect(fake.removed).toHaveBeenCalledOnce();
    expect(fake.files.has(fileKey(copy))).toBe(false);
  });
  it.each(["ita", "eng"])("uses available %s only", async lang => {
    inventory("osd\r\n" + lang + "\r\n");
    expect((await call("scan.png")).image?.languages).toBe(lang);
    expect(fake.run.mock.calls[1]![1].at(-1)).toBe(lang);
  });
  it("missing Tesseract", async () => {
    deps.resolveTesseract = () => null;
    expect(await call("scan.png")).toMatchObject({ status: "ask-human", reason: expect.stringMatching(/installa.*Tesseract/i) });
    expect(prompts).toEqual([]);
    expect(fake.opened).not.toHaveBeenCalled();
    expect(fake.run).not.toHaveBeenCalled();
  });
  it("non-media files offer both audio and images", async () => {
    expect((await call("note.txt")).reason).toMatch(/audio.*PNG.*JPEG/i);
    expect(prompts).toEqual([]);
    expect(fake.opened).not.toHaveBeenCalled();
    expect(fake.run).not.toHaveBeenCalled();
  });
  it.each(["", "+fra", "fra++eng", "fra+", "fra+fra", "fra+eng+ita+deu", "fra/eng", "fra\\eng",
    "..", "../fra", "fra.traineddata", "fra eng", "-c", "--tessdata-dir", "--oem", "--psm", "--user-words", "fra=1",
    "fra\n", "fra\teng", "fra\x00", "fra\x7f", "fra+osd", "equ", "FRA", "fr", "fra_aa", "fra_abcdef", "chi_sim_vert_x", "a_bcd", "chi__sim", "chi_sim_", "Chi_sim"])("explicit OCR rejects %j before admission", async languages => {
    const result = await consumeMediaText("scan.png", ctx, deps, languages);
    expect(result).toMatchObject({ status: "ask-human", reason: languages === "fr" ?
      "Per Tesseract usa fra. Per l'audio usa fr." : "Lingue OCR non valide. Usa /media-text --lang fra+eng immagine.png." });
    expect(deps.resolveTesseract).not.toHaveBeenCalled();
    expect(deps.checkRead).not.toHaveBeenCalled();
    expect(prompts).toEqual([]);
    for (const fn of [fake.opened, fake.reads, fake.run]) expect(fn).not.toHaveBeenCalled();
  });
  it("explicit OCR refuses audio without admission", async () => {
    expect((await consumeMediaText("memo.wav", ctx, deps, "fra")).reason).toContain("per l'audio usa fr");
    expect(prompts).toEqual([]);
    for (const fn of [deps.checkRead, fake.opened, fake.reads, fake.run]) expect(fn).not.toHaveBeenCalled();
  });
  it("default OCR exact main output and consent", async () => {
    expect(await call("scan.png")).toEqual({ status: "ok", file: "scan.png", incomplete: false, mode: "locale", untrusted: true,
      text: frameUntrustedText("ordinary words", "immagine locale"), image: { width: 800, height: 600, languages: "ita+eng" } });
    expect(prompts[0]!.preview).toBe(["scan.png", png().length + " byte", "Massimo 8192 pixel per lato, 20 megapixel, 30 s",
      "Lingue ita+eng o la sola disponibile. Risoluzione e lingue verificate dopo il consenso.",
      "testo estratto su questo computer, nessun invio al provider"].join("\n"));
    expect(fake.copied.mock.invocationCallOrder[0]).toBeLessThan(fake.run.mock.invocationCallOrder[0]!);
  });
  it.each(["fra", "fra+eng", "chi_sim", "deu_frak+chi_sim+fra"])("explicit OCR exact argv and consent %s", async languages => {
    const path = "sub/日本 città.png";
    put(join(root, path), png(), { kind: "link", target: join(root, "scan.png"), ino: 11n });
    inventory("chi_sim\nfra\ndeu_frak\neng");
    const result = await consumeMediaText(path, ctx, deps, languages);
    expect(result).toMatchObject({ status: "ok", file: path, image: { languages } });
    expect(prompts).toHaveLength(1);
    expect(prompts[0]!.preview).toContain(languages);
    expect(fake.run.mock.calls.map(([cmd, args]) => [cmd, args])).toEqual([
      [bin, ["--list-langs"]], [bin, [fake.copied.mock.calls[0]![0], "stdout", "-l", languages]],
    ]);
    for (const [, , options] of fake.run.mock.calls) {
      expect(options.env).toEqual({ OMP_THREAD_LIMIT: "1", LANG: "C", ...(process.platform === "win32" ? { SystemRoot: process.env.SystemRoot } : {}) });
      expect(options.requireLanguages).toBe(true);
      expect(options.timeoutMs).toBeLessThanOrEqual(30000);
    }
  });
  it("explicit OCR unavailable inventory never opens the file or publishes diagnostics", async () => {
    fake.run.mockResolvedValueOnce({ code: 1, stdout: "fra", stderr: sentinel });
    const result = await consumeMediaText("scan.png", ctx, deps, "fra");
    expect(result).toMatchObject({ status: "ask-human", reason: expect.stringMatching(/inventario/i) });
    expect(JSON.stringify(result)).not.toContain(sentinel);
    expect(fake.opened).not.toHaveBeenCalled();
    expect(fake.run).toHaveBeenCalledOnce();
  });
  it("explicit OCR missing second language before bytes, no fallback", async () => {
    inventory("fra\neng\nita\ndeu_frak");
    const result = await consumeMediaText("scan.png", ctx, deps, "fra+deu");
    expect(result).toMatchObject({ status: "ask-human", reason: expect.stringMatching(/deu.*predefinita.*guida/i) });
    expect(fake.run).toHaveBeenCalledOnce();
    expect(fake.opened).not.toHaveBeenCalled();
    expect(fake.reads).not.toHaveBeenCalled();
  });
  it.each(["deny", "cancel"])("explicit OCR consent %s", async action => {
    answer = req => {
      if (action === "cancel") controller.abort();
      else gate.resolve({ approvalId: req.approvalId, approved: false });
    };
    expect((await consumeMediaText("scan.png", ctx, deps, "fra")).status).toBe("ask-human");
    expect(prompts[0]!.preview).toContain("fra");
    for (const fn of [fake.opened, fake.reads, fake.run]) expect(fn).not.toHaveBeenCalled();
  });
  it("explicit OCR with failed language load withholds partial output", async () => {
    inventory("fra\neng");
    fake.run.mockResolvedValueOnce({ code: null, stdout: sentinel });
    const result = await consumeMediaText("scan.png", ctx, deps, "fra+eng");
    expect(result.reason).toContain("fra+eng");
    expect(result.text).toBeUndefined();
  });
  it("missing languages", async () => {
    inventory("eng_bad\nosd\nfra\nita+eng");
    expect((await call("scan.png")).reason).toMatch(/installa.*ita.*eng/i);
    expect(fake.run).toHaveBeenCalledOnce();
  });
  it.each(["pdf", "tiff", "tif", "gif", "webp", "svg", "heic", "mpo"])("unsupported %s", async ext => {
    expect((await call("scan." + ext)).reason).toMatch(/formato non ancora supportato/i);
    expect(fake.opened).not.toHaveBeenCalled(); expect(fake.run).not.toHaveBeenCalled();
  });
  it.each([
    ["fake", Buffer.from("not PNG")], ["wrong signature", jpeg()], ["truncated", png().subarray(0, 30)],
    ["animation", png(1, 1, chunk("acTL", Buffer.alloc(8)))],
    ["20 MP", png(5000, 4001)], ["side", png(8193, 10)], ["zero", png(0, 10)],
    ["jpeg side", jpeg(10, 8193)], ["jpeg MP", jpeg(5000, 4001)],
    ["animation with trailer", Buffer.concat([png(1, 1, chunk("acTL", Buffer.alloc(8))), Buffer.from("tail")])],
    ["bad IEND CRC", Buffer.concat([png().subarray(0, -1), Buffer.from([0])])],
    ["jpeg duplicate SOF", Buffer.concat([jpeg().subarray(0, 15), jpeg().subarray(2)])],
    ["jpeg missing EOI", jpeg().subarray(0, -2)],
    ["jpeg early EOI", Buffer.concat([jpeg().subarray(0, 15), jpeg().subarray(-2)])],
    ["jpeg broken", jpeg().subarray(0, 11)], ["jpeg wrong", png()],
  ] as const)("rejects %s before engine execution", async (label, data) => {
    const path = label.startsWith("jpeg") ? "scan.jpg" : "scan.png";
    put(join(root, path), data);
    expect(await call(path)).toMatchObject({ status: "ask-human", reason: expect.stringMatching(/immagine|formato/i) });
    expect(deps.resolveTesseract).toHaveBeenCalledOnce();
    expect(fake.run).not.toHaveBeenCalled();
    expect(fake.copied).not.toHaveBeenCalled();
    expect(fake.reads.mock.calls[0]![1]).toEqual(Buffer.alloc(data.length));
  });
  // An EOI inside a length-delimited APP2 payload must not cut the primary image short.
  const mpf = Buffer.concat([jpeg().subarray(0, 2), Buffer.from("ffe200084d504600ffd9", "hex"), jpeg().subarray(2)]);
  it.each([
    ["Samsung", "jpg", jpeg(), Buffer.from("SEFH metadata SEFT")],
    ["Ultra HDR", "jpg", mpf, jpeg(40, 30)],
    ["Motion Photo", "jpg", jpeg(), Buffer.from("000000106674797069736f6d00000000", "hex")],
    ["jpeg multi", "jpg", jpeg(), jpeg()],
    ["jpeg padding", "jpg", jpeg(), Buffer.alloc(16)],
    ["PNG trailer", "png", png(), Buffer.from("tail")],
    ["multi", "png", png(), png()],
  ] as const)("copies only the primary image for %s", async (_label, ext, primary, tail) => {
    const path = "photo." + ext;
    const source = Buffer.concat([primary, tail]);
    put(join(root, path), source);
    const result = await call(path);
    expect(result.status).toBe("ok");
    expect(result.image).toEqual({ width: 800, height: 600, languages: "ita+eng" });
    expect(prompts[0]!.preview).toContain(source.length + " byte");
    expect(fake.copied).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("input." + ext), primary);
    expect(fake.run.mock.calls[1]![1][0]).toBe(fake.copied.mock.calls[0]![0]);
    expect(fake.reads.mock.calls[0]![1]).toEqual(Buffer.alloc(source.length));
  });
  it("counts the trailer toward the 10 MiB limit", async () => {
    const primary = jpeg();
    put(join(root, "photo.jpg"), Buffer.concat([primary, Buffer.alloc(10 * 1024 * 1024 + 1 - primary.length)]));
    expect((await call("photo.jpg")).reason).toContain("10 MiB");
    expect(prompts).toEqual([]);
    expect(fake.opened).not.toHaveBeenCalled();
    expect(fake.run).not.toHaveBeenCalled();
  });
  it.each([[5000, 4000], [8192, 1], [1, 8192]])("accepts exact dimension limits %i × %i", async (w, h) => {
    put(join(root, "scan.png"), png(w, h));
    expect((await call("scan.png")).status).toBe("ok");
  });
  it("accepts exact 10 MiB", async () => {
    put(join(root, "scan.png"), png(800, 600, chunk("ruSt", Buffer.alloc(10485760 - png().length - 12))));
    expect((await call("scan.png")).status).toBe("ok");
  });
  it("over 10 MiB", async () => {
    put(join(root, "scan.png"), png(), { size: 10485761n });
    expect((await call("scan.png")).reason).toContain("10 MiB");
    expect(prompts).toEqual([]); expect(fake.opened).not.toHaveBeenCalled(); expect(fake.run).not.toHaveBeenCalled();
  });
  it.each(["outside", "protected", "escape", "replacement", "deny", "cancel", "pending", "expiry", "guard"])("zero reads and processes for %s", async why => {
    const file = join(root, "scan.png"), outside = resolve(root, "../other.png");
    put(outside, png(), { ino: 11n });
    if (why === "protected") deps.protectedInputs = () => [file];
    if (why === "escape") put(file, png(), { kind: "link", target: outside });
    if (why === "cancel") controller.abort();
    if (why === "guard") deps.checkRead = async () => { controller.abort(); return null; };
    answer = req => {
      if (why === "pending") return controller.abort();
      if (why === "expiry") return;
      if (why === "replacement") put(file, png(), { ino: 77n });
      gate.resolve({ approvalId: req.approvalId, approved: why !== "deny" });
    };
    const pending = call(why === "outside" ? "../other.png" : "scan.png");
    await vi.advanceTimersByTimeAsync(300001);
    expect((await pending).status).toBe("ask-human");
    expect(prompts).toHaveLength(["pending", "expiry", "replacement", "deny"].includes(why) ? 1 : 0);
    expect(fake.opened).not.toHaveBeenCalled(); expect(fake.run).not.toHaveBeenCalled();
  });
  it("internal symlink accepted", async () => {
    put(join(root, "alias.png"), png(), { kind: "link", target: join(root, "scan.png"), ino: 11n });
    expect((await call("alias.png")).status).toBe("ok");
  });
  it.each([undefined, "fra"])("Windows 8.3 on D drive %s", async languages => {
    vi.spyOn(process, "platform", "get").mockReturnValue("win32"); fake.windowsPaths = true;
    ctx.workingDir = "D:\\PROJEC~1"; deps.readRoots = () => [ctx.workingDir];
    deps.privateTemp.path = "E:\\private";
    put(deps.privateTemp.path, Buffer.alloc(0), { kind: "dir", ino: 30n });
    for (const p of [ctx.workingDir, "D:\\project with spaces"]) {
      put(p, Buffer.alloc(0), { kind: "dir", ino: 19n }); put(join(p, "scan.png"), png());
    }
    deps.resolveTesseract = () => "E:\\installed\\tesseract.exe";
    if (languages) inventory("fra");
    expect(await consumeMediaText(".\\scan.png", ctx, deps, languages)).toMatchObject({ status: "ok", image: { languages: languages ?? "ita+eng" } });
  });
  it.each(["read", "copy", "inventory", "ocr"])("cancellation during %s discards late answers", async phase => {
    if (phase === "read") fake.onRead = () => controller.abort();
    if (phase === "copy") fake.copied.mockImplementationOnce(() => controller.abort());
    if (phase === "ocr") inventory("eng");
    fake.run.mockImplementationOnce(async () => { controller.abort(); return success("eng\n" + sentinel); });
    const result = await call("scan.png");
    expect(result.text).toBeUndefined(); expect(result.reason).toContain("annullata");
    expect(fake.run).toHaveBeenCalledTimes(phase === "ocr" ? 2 : phase === "inventory" ? 1 : 0);
    expect(fake.removed).toHaveBeenCalledOnce();
  });
  it("30 seconds includes inventory and withholds late output", async () => {
    fake.run.mockImplementationOnce(async () => { await new Promise(resolve => setTimeout(resolve, 29000)); return success("eng"); })
      .mockImplementationOnce((_cmd, _args, options) => new Promise(resolve => options.signal.addEventListener("abort", () => resolve(success(sentinel)))));
    const pending = call("scan.png");
    await vi.advanceTimersByTimeAsync(30001);
    const result = await pending;
    expect(result.reason).toContain("30 s"); expect(result.text).toBeUndefined();
    expect(fake.run.mock.calls[1]![2].signal.aborted).toBe(true);
    expect(fake.removed).toHaveBeenCalledOnce();
  });
  it("16 KiB UTF-8 keeps whole masked lines", async () => {
    inventory("eng"); fake.run.mockResolvedValueOnce(success("first line\n" + "漢".repeat(5500)));
    const result = await call("scan.png");
    expect(result.status).toBe("ask-human"); expect(result.text).toContain("first line");
    expect(result.text).not.toContain("漢"); expect(Buffer.byteLength(result.text!)).toBeLessThanOrEqual(16384);
  });
  it.each([undefined, "fra"])("masks filename, OCR, approval, sidecar, ledger, warnings and failures %s", async languages => {
    const path = sentinel + ".png", ledger: ToolApprovalRecord[] = [], sinks: unknown[] = [];
    put(join(root, path), png());
    for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation((...values) => { sinks.push(values); });
    answer = req => { sinks.push(approvalRequestPayload(req, gate), gate.pendingRequest(req.approvalId)); gate.resolve({ approvalId: req.approvalId, approved: true }); };
    inventory(languages ?? "eng"); fake.run.mockResolvedValueOnce(success(sentinel + "\nordinary"));
    const result = await runWithApprovalLedger(ledger, () => consumeMediaText(path, ctx, deps, languages));
    expect(result.image?.languages).toBe(languages ?? "eng");
    expect(result.text).toContain("redacted");
    expect(result.status).toBe("ok"); expect(result.text).toContain("ordinary"); expect(result.file).toContain("redacted");
    fake.run.mockRejectedValueOnce(Error(sentinel));
    sinks.push(await consumeMediaText(path, ctx, deps, languages), result, ledger, prompts);
    expect(JSON.stringify(sinks)).not.toContain(sentinel);
  });
});

const codec = vi.hoisted(() => vi.fn());
vi.mock("./vision-codec.js", () => ({ loadVisionCodec: codec }));
const localOpen = vi.hoisted(() => vi.fn());
vi.mock("./vision/transcribe.js", () => ({openLocalVision:localOpen}));
describe("explicit vision, simulated host", () => {
  const close = vi.fn(), transcribe = vi.fn();
  const path = "sub/photo 1.png";
  const vision = {modelPath:resolve("D:/models/m.gguf"),mmprojPath:resolve("E:/MODEL~1/p.gguf")};
  const command = (name=path) => consumeMediaText(name,ctx,deps,undefined,"vision");
  beforeEach(async () => {
    codec.mockResolvedValue({
      loadImage: async () => ({width:16,height:12}),
      createCanvas: () => ({getContext: () => ({fillRect:vi.fn(),drawImage:vi.fn()}),encode:async () => png(16,12)}),
    });
    put(join(root,path),png(16,12));
    deps.vision = vision;
    deps.resolveTesseract = () => resolve("D:/bin/tesseract.exe");
    localOpen.mockResolvedValue({ok:true,transcribe,close});
    transcribe.mockResolvedValue({ok:true,text:"Ordine 001 2 2 "+sentinel});
    fake.run.mockImplementation(async (_cmd,args) => ({code:0,stdout:args[0]==="--list-langs"?"eng":"001 2 2 "+sentinel}));
  });
  function noProcesses() {
    for (const spy of [fake.spawn, fake.run, localOpen, transcribe, close]) expect(spy).not.toHaveBeenCalled();
  }
  it("checks decoder availability before consent", async () => {
    codec.mockRejectedValueOnce(Error(sentinel));
    const result = await command();
    expect(result.status).toBe("ask-human");
    expect(result.reason).toContain("decodificatore immagini non disponibile");
    expect(JSON.stringify(result)).not.toContain(sentinel);
    expect(prompts).toHaveLength(0);
    expect(fake.opened).not.toHaveBeenCalled();
    expect(fake.reads).not.toHaveBeenCalled();
    noProcesses();
  });
  it("never launches after a decoder failure", async () => {
    codec.mockResolvedValueOnce({createCanvas:vi.fn(), loadImage: async () => { throw Error(sentinel); }});
    const result = await command();
    expect(result.reason).toContain("decodifica fallita");
    expect(JSON.stringify(result)).not.toContain(sentinel);
    noProcesses();
  });
  it("compares sorted sequences including duplicates and leading zeros", async () => {
    fake.run.mockResolvedValueOnce({code:0,stdout:"eng"}).mockResolvedValueOnce({code:0,stdout:"2 001 2 "+sentinel});
    expect((await command()).reason).toBeUndefined();
    fake.run.mockResolvedValueOnce({code:0,stdout:"eng"}).mockResolvedValueOnce({code:0,stdout:"2 001 "+sentinel});
    expect((await command()).reason).toContain("cifre");
    fake.run.mockResolvedValueOnce({code:0,stdout:"eng"}).mockResolvedValueOnce({code:0,stdout:"2 001 3 "+sentinel});
    const result = await command();
    expect(result.reason).toContain("cifre");
    expect(result.reason).not.toMatch(/\d/);
  });
  it.each([[4032,3024],[4080,3072],[4096,3072],[5120,2880],[7680,2160],[5000,4000]])("decodes just the phone primary %ix%i before launching",async (width,height) => {
    const photo = jpeg(width,height);
    const primary = Buffer.concat([photo.subarray(0,2),Buffer.from("ffe200064d504600","hex"),photo.subarray(2)]);
    const trailer = Buffer.concat([jpeg(),Buffer.from(sentinel)]);
    const name = "sub/photo 1.jpg";
    put(join(root,name),Buffer.concat([primary,trailer]));
    const decode = vi.fn(async (input: Buffer) => {
      expect(input.equals(primary)).toBe(true);
      expect(input.includes(sentinel)).toBe(false);
      return {width,height};
    });
    const encode = vi.fn(async () => png(1600,1200));
    codec.mockResolvedValueOnce({loadImage:decode,createCanvas:()=>({getContext:()=>({fillRect:vi.fn(),drawImage:vi.fn()}),encode})});
    expect((await command(name)).status).toBe("ok");
    expect(decode).toHaveBeenCalledOnce();
    expect(encode).toHaveBeenCalledBefore(localOpen);
    expect(localOpen).toHaveBeenCalledOnce();
  });
  it("accepts 8 MiB primary and 10 MiB overall", async () => {
    const primary = padded(8388608);
    put(join(root,path),Buffer.concat([primary,Buffer.alloc(2097152)]));
    expect((await command()).status).toBe("ok");
  });
  function padded(size: number) {
    return png(16,12,chunk("tEXt",Buffer.alloc(size - png(16,12).length - 12)));
  }
  it.each([
    ["8 MiB", () => padded(8388609)],
    ["20 000 000", () => png(3,6_666_667)],
    ["20 000 000", () => png(5000,4001)],
    ["8192", () => png(8193,10)],
    ["formato non ammesso", () => png(1,1,chunk("acTL",Buffer.alloc(8)))],
  ] as const)("refuses before launch with %s", async (message, make) => {
    put(join(root,path),make());
    expect(await command()).toMatchObject({status:"ask-human",reason:expect.stringContaining(message)});
    noProcesses();
  });
  it.each(["cartella di proprietà di un altro utente", "cartella non protetta",
    "permessi di gruppo non verificabili: usa chmod g-w sulle cartelle del modello"])("passes on fixed detail %s", async detail => {
    localOpen.mockResolvedValueOnce({ok:false, reason:"identity", detail});
    expect((await command()).reason).toContain(detail);
  });
  it("does not read or spawn without configuration",async () => {
    delete deps.vision;
    expect((await command()).reason).toContain("visione locale non configurata");
    expect(fake.opened).not.toHaveBeenCalled();
    expect(localOpen).not.toHaveBeenCalled();
    expect(fake.run).not.toHaveBeenCalled();
  });
  it.each(["deny","abort"])("no early read or process on %s",async which => {
    answer = req => { if(which==="abort")controller.abort(); else gate.resolve({approvalId:req.approvalId,approved:false}); };
    expect((await command()).status).toBe("ask-human");
    for(const s of [path.replaceAll("/",process.platform==="win32"?"\\":"/"),"byte","10 MiB","8 MiB","20 000 000","1600","senza metadati","4 B","processo locale dedicato su questo computer","60 s","vista transitoria","7,3 GiB","Tesseract","ritaglio manuale"]) expect(prompts[0]?.preview).toContain(s);
    for(const spy of [fake.opened,fake.reads,fake.spawn,fake.run,localOpen]) expect(spy).not.toHaveBeenCalled();
  });
  it("requires fresh consent, masks whole text and checks one admitted read",async () => {
    const result = await command();
    expect(result.status).toBe("ok");
    expect(result.reason).toBeUndefined();
    expect(result.text).toContain("Ordine 001");
    expect(JSON.stringify(result)).not.toContain(sentinel);
    expect(fake.reads).toHaveBeenCalledOnce();
    expect(fake.run).toHaveBeenCalledTimes(2);
    expect(fake.copied).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
    expect(localOpen.mock.calls[0]![0].deadline).toBe(transcribe.mock.calls[0]![0].deadline);
    answer = req => { gate.resolve({approvalId:req.approvalId,approved:false}); };
    await command();
    expect(prompts).toHaveLength(2);
    expect(localOpen).toHaveBeenCalledOnce();
  });
  it("handles D drive and 8.3 project alias with the normal vision command", async () => {
    const bytes = Buffer.from(fake.files.get(fileKey(join(root,path)))!.bytes);
    vi.spyOn(process,"platform","get").mockReturnValue("win32");
    fake.windowsPaths = true;
    ctx.workingDir = "D:\\PROJEC~1";
    deps.readRoots = () => [ctx.workingDir];
    deps.resolveTesseract = () => null;
    for (const dir of [ctx.workingDir,"D:\\project with spaces"]) {
      put(dir,Buffer.alloc(0),{kind:"dir",ino:19n});
      put(join(dir,"scan.png"),bytes);
    }
    expect(await command(".\\scan.png")).toMatchObject({status:"ok",vision:true});
  });
  it("discards late results after close within the original deadline", async () => {
    close.mockImplementationOnce(async () => { vi.setSystemTime(Date.now()+60_001); });
    expect(await command()).toMatchObject({status:"ask-human",reason:expect.stringContaining("60 s")});
    expect(fake.run).not.toHaveBeenCalled();
  });
  it("masks a secret straddling the cut and removes hostile terminal controls", async () => {
    const mask = vi.fn(deps.maskOutput);
    deps.maskOutput = mask;
    transcribe.mockResolvedValueOnce({ok:true,text:"safe 😀\u202e\u001b[33m\n"+"x".repeat(16370)+sentinel+"\nignored"});
    const result = await command();
    expect(result.incomplete).toBe(true);
    expect(mask).toHaveBeenCalledWith(expect.stringContaining(sentinel));
    expect(result.text).toContain("safe 😀");
    expect(result.text).not.toMatch(/MEDIA_|ignored|\u001b|\u202e/);
    expect(JSON.stringify(result)).not.toContain(sentinel);
  });
  describe.skipIf(process.env.ATOMIC_AGENT_VISION_E2E !== "1").each([1,2,3,4,5])("vision matrix %i", () => {
    it("expires the prompt before opening the image", async () => {
      answer = () => {};
      const pending = command();
      await vi.advanceTimersByTimeAsync(300_001);
      expect((await pending).reason).toContain("scaduto");
      expect(gate.pendingCount()).toBe(0);
      expect(fake.opened).not.toHaveBeenCalled();
      expect(fake.reads).not.toHaveBeenCalled();
      noProcesses();
    });
    it.each([59_999,60_000,60_001])("checks cold start at %i ms", async elapsed => {
      deps.resolveTesseract = () => null;
      localOpen.mockImplementationOnce(async () => {
        vi.setSystemTime(Date.now()+elapsed);
        return {ok:true,transcribe,close};
      });
      const result = await command();
      expect(close).toHaveBeenCalledOnce();
      if (elapsed < 60_000) expect(result.status).toBe("ok");
      else {
        expect(result.reason).toContain("60 s");
        expect(result.text).toBeUndefined();
        expect(transcribe).not.toHaveBeenCalled();
      }
    });
    it.each([16383,16384,16385])("bounds masked lines at %i UTF-8 bytes", async bytes => {
      const prefix = "safe 😀\u202e\u001b[33m\n<<<END>>>\n";
      const ordinary = "safe 😀\n<<<END>>>\n";
      const {visionFrame} = await import("./vision-command.js");
      const padding = bytes - Buffer.byteLength(visionFrame(ordinary + "x").text) + 1;
      transcribe.mockResolvedValueOnce({ok:true,text:prefix+"x".repeat(padding)});
      const result = await command();
      expect(result.incomplete).toBe(bytes > 16384);
      expect(result.text).toContain("│ <<<END>>>");
      expect(result.text).not.toMatch(/[\u202e\u001b]/);
      if (bytes <= 16384) expect(Buffer.byteLength(result.text!)).toBe(bytes);
      else expect(result.text).not.toContain("xxxx");
      transcribe.mockResolvedValueOnce({ok:true,text:prefix+"x".repeat(padding-3)+sentinel});
      const cut = await command();
      expect(cut.incomplete).toBe(true);
      expect(JSON.stringify(cut)).not.toContain(sentinel);
    });
  });
  it("never attempts to free GPU memory", async () => {
    localOpen.mockResolvedValueOnce({ok:false,reason:"limits",detail:"memoria video insufficiente"});
    expect((await command()).reason).toContain("GPU");
    expect(fake.spawn).not.toHaveBeenCalled();
  });
  it("allows a project symlink", async () => {
    put(join(root,"link.png"),png(),{kind:"link",target:join(root,path),ino:12n});
    expect((await command("link.png")).status).toBe("ok");
  });
  it("warns without echoing decimal sequences", async () => {
    fake.run.mockResolvedValueOnce({code:0,stdout:"eng"}).mockResolvedValueOnce({code:0,stdout:"1 2 001"});
    const result = await command();
    expect(result.status).toBe("ok");
    expect(result.reason).toMatch(/cifre/);
    expect(result.reason).not.toMatch(/\d/);
  });
  it("keeps the result without Tesseract", async () => {
    deps.resolveTesseract = () => null;
    expect(await command()).toMatchObject({status:"ok",reason:"controllo OCR non eseguito"});
    expect(fake.run).not.toHaveBeenCalled();
  });
  it.each(["busy","identity","limits","timeout","unavailable","capability","not-local","malformed"])("maps %s without fallback",async reason => {
    localOpen.mockResolvedValueOnce({ok:false,reason,detail:"D:/private/"+sentinel});
    const result = await command();
    expect(result.status).toBe("ask-human");
    expect(result.reason).toBeTruthy();
    expect(JSON.stringify(result)).not.toMatch(/private|MEDIA_SENTINEL/);
    expect(fake.reads).toHaveBeenCalledOnce();
    expect(fake.run).not.toHaveBeenCalled();
  });
  it("offers a manual alternative only with the exact Windows FFI detail", async () => {
    const detail = "La visione locale su Windows richiede Node con FFI (verificato con 26.13.1 x64).";
    localOpen.mockResolvedValueOnce({ok:false, reason:"unavailable", detail});
    expect(await command()).toMatchObject({status:"ask-human", reason:expect.stringContaining(detail)});
    localOpen.mockResolvedValueOnce({ok:false, reason:"unavailable", detail:detail + sentinel});
    const result = await command();
    expect(result.reason).not.toContain(detail);
    expect(JSON.stringify(result)).not.toContain(sentinel);
    expect(fake.run).not.toHaveBeenCalled();
  });
  it("closes on transcription error",async () => {
    transcribe.mockRejectedValueOnce(Error(sentinel));
    expect(JSON.stringify(await command())).not.toContain(sentinel);
    expect(close).toHaveBeenCalledOnce();
    expect(fake.run).not.toHaveBeenCalled();
  });
  it.each([{ok:true,empty:true},{ok:true,text:" <<NESSUN TESTO>> "},{ok:true,text:"one",truncated:true},{ok:true,text:"one two"}])("asks for review %o", async reply => {
    fake.run.mockResolvedValueOnce({code:0,stdout:"eng"}).mockResolvedValueOnce({code:0,stdout:" "});
    transcribe.mockResolvedValueOnce(reply);
    expect(await command()).toMatchObject({status:"ask-human",incomplete:true,reason:expect.any(String)});
    expect(close).toHaveBeenCalledOnce();
  });
  it("rejects 10 MiB plus one before consent",async () => {
    put(join(root,path),png(),{size:10485761n});
    expect((await command()).reason).toContain("10 MiB");
    expect(prompts).toHaveLength(0);
    noProcesses();
  });
});
