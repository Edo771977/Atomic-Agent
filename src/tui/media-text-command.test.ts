import { afterEach, expect, it, vi } from "vitest";
import * as configs from "../config/index.js";
import { dispatchSlashCommand } from "./commands/slash-command-handler.js";
import { filterSlashCommands, SLASH_COMMANDS } from "./commands/slash-commands.js";
import { MENU, menuRoots, toSlashCommands } from "./menu/menu-registry.js";

function enable(enabled: boolean) {
  vi.spyOn(configs, "getConfig").mockReturnValue({
    browser: { scenarios: { enabled: false } }, tools: { mediaText: { enabled } },
  } as configs.AtomicAgentConfig);
}
afterEach(() => vi.restoreAllMocks());

it("off preserves the menu, help and autocomplete and uses ordinary unknown-command feedback", () => {
  enable(false);
  expect(menuRoots("session")).toEqual(MENU.filter(row => row.group === "session" && !row.parent));
  expect(toSlashCommands().map(row => row.name)).not.toContain("media-text");
  expect(filterSlashCommands("")).toEqual(SLASH_COMMANDS);
  expect(filterSlashCommands("media-text")).toEqual([]);
  const ordinary = dispatchSlashCommand("/fixture-unknown clip.wav");
  expect(dispatchSlashCommand("/media-text clip.wav")).toEqual({
    ...ordinary,
    systemMessage: ordinary.systemMessage?.replace("fixture-unknown", "media-text"),
  });
  for (const verb of ["attach", "detach"]) {
    expect(dispatchSlashCommand(`/media-text ${verb}`)).toEqual(dispatchSlashCommand(`/media-text clip.wav`));
  }
});
it.each(["attach", "detach"] as const)("routes the human %s verb without requesting a transcription", verb => {
  enable(true);
  expect(dispatchSlashCommand(`/media-text ${verb}`)).toMatchObject({ actions: [], mediaTextAttachment: verb });
  expect(dispatchSlashCommand(`/media-text "${verb}"`)).toMatchObject({ actions: [], mediaTextPath: verb });
});
it.each([["a.wav", "a.wav"], ["sub/a.wav", "sub/a.wav"], ['"sub/voce città.wav"', "sub/voce città.wav"],
  ['"LONGPR~1\\VOCE.WAV"', "LONGPR~1\\VOCE.WAV"], ["'sub/voce città.wav'", "sub/voce città.wav"]])(
  "routes %s only to the human command", (arg, path) => {
    enable(true);
    expect(menuRoots("session").some(row => row.id === "session.media-text")).toBe(true);
    expect(filterSlashCommands("media-text")[0]?.name).toBe("media-text");
    expect(dispatchSlashCommand("/media-text " + arg)).toMatchObject({ actions: [], mediaTextPath: path });
  },
);
it.each(["", "a.wav b.wav", '"a.wav" "b.wav"', '""', '"a.wav', "D:\\a.wav", "D:a.wav", "/a.wav"])(
  "shows usage without dispatching invalid input %s", arg => {
    enable(true);
    const result = dispatchSlashCommand("/media-text " + arg);
    expect(result.systemMessage).toContain("Usage: /media-text <file>");
    expect(result).not.toHaveProperty("mediaTextPath");
  },
);

it.each(["fra", "fra+eng", "chi_sim", "deu_frak+fra+eng", "chi_sim_vert", "chi_tra_vert", "jpn_vert", "kor_vert", "deu_latf", "srp_latn", "chi_sim_vert+eng", "aaa_aaaaa_bbbbb+bbb_aaaaa_bbbbb+ccc_aaaaa_bbbbb"])("OCR syntax %s", languages => {
  enable(true);
  expect(dispatchSlashCommand('/media-text --lang ' + languages + ' "sub/日本 città.png"'))
    .toMatchObject({ mediaTextPath: "sub/日本 città.png", mediaTextLanguages: languages });
});
it.each(["--lang", "--lang fra", "--lang=fra scan.png", "--lang fra eng scan.png", '--lang "fra eng" scan.png',
  "--lang fra\teng scan.png", "--lang fra\nscan.png", "--lang fra+ scan.png", "--lang -c scan.png", "--lang equ scan.png"])(
  "OCR syntax refuses %s", args => {
    enable(true);
    const result = dispatchSlashCommand("/media-text " + args);
    expect(result).not.toHaveProperty("mediaTextPath");
    if (!["--lang fra+ scan.png", "--lang -c scan.png", "--lang equ scan.png"].includes(args)) expect(result.systemMessage).toContain("Usage:");
    else expect(result.systemMessage).toBe("Lingue OCR non valide. Usa /media-text --lang fra+eng immagine.png.");
  });
it.each(["./--lang", "sub/--lang.png", "sub/--lang fra.png"])("OCR literal %s", path => {
  enable(true);
  const result = dispatchSlashCommand("/media-text " + (path.includes(" ") ? '"' + path + '"' : path));
  expect(result.mediaTextPath).toBe(path);
  expect(result).not.toHaveProperty("mediaTextLanguages");
});

it.each([["it", "ita"], ["fr", "fra"], ["pl", "pol"], ["ja", "jpn"], ["tr", "tur"], ["fi", "fin"]])("suggests the right engine code without conversion %s", (code, ocr) => {
  enable(true);
  for (const [invalid, ext, hint] of [[ocr, "wav", "per l'audio usa " + code], [code, "jpg", "Tesseract usa " + ocr]] as const) {
    const refused = dispatchSlashCommand("/media-text --lang " + invalid + " note." + ext);
    expect(refused.systemMessage).toContain(hint);
    expect(refused).not.toHaveProperty("mediaTextPath");
  }
  expect(dispatchSlashCommand("/media-text --lang " + code + " note.wav").mediaTextLanguages).toBe(code);
  expect(dispatchSlashCommand("/media-text --lang " + ocr + " note.jpg").mediaTextLanguages).toBe(ocr);
});
it("selects audio syntax by extension and suggests Tesseract for images", () => {
  enable(true);
  expect(dispatchSlashCommand('/media-text --lang it "audio/nota vocale.ogg"'))
    .toMatchObject({ mediaTextPath: "audio/nota vocale.ogg", mediaTextLanguages: "it" });
  expect(dispatchSlashCommand("/media-text --lang it scan.png").systemMessage).toContain("Tesseract usa ita");
  expect(dispatchSlashCommand("/media-text --lang fra+eng scan.wav").systemMessage).toContain("una sola lingua");
});
it("explicit OCR audio choice stops at dispatch", () => {
  enable(true);
  const result = dispatchSlashCommand('/media-text --lang fra "sub/été.MP3"');
  expect(result.systemMessage).toContain("per l'audio usa fr");
  expect(result).not.toHaveProperty("mediaTextPath");
});

it.each(["\t", "   ", " \t "])("OCR separators %j", sep => {
  enable(true);
  expect(dispatchSlashCommand('/media-text --lang' + sep + 'fra' + sep + '"sub/été ici.png"'))
    .toMatchObject({ mediaTextPath: "sub/été ici.png", mediaTextLanguages: "fra" });
});

it("selects vision only on explicit request", () => {
  enable(true);
  const run = (args:string) => dispatchSlashCommand("/media-text "+args);
  expect(run("photo.png")).not.toHaveProperty("mediaTextEngine");
  expect(run("--engine ocr photo.png")).toEqual(run("photo.png"));
  expect(run('--engine vision "sub/photo 1.jpg"')).toMatchObject({mediaTextPath:"sub/photo 1.jpg",mediaTextEngine:"vision"});
  expect(run("--engine vision --lang eng a.png").systemMessage).toContain("--lang");
  for (const arg of ["--engine vision x.wav","--engine unknown a.png","--lang eng --engine vision a.png","--engine vision --lang ita x.jpg"]) {
    expect(run(arg)).not.toHaveProperty("mediaTextPath");
  }
});
