import { expect, it } from "vitest";
import { checkTrace, checkProvider, checkSession, checkSymbols, checkBytes, isShortReview } from "./privacy.js";

const sent = {sessionId: "one", turnIndex: 1, marker: "SENTINEL", message: "user SENTINEL"};
const start = { ...{ sessionId: "one", turnIndex: 1 }, type: "turn_started", userMessage: sent.message };
const prompt = { sessionId: "one", turnIndex: 1, type: "prompt_captured", tail: sent.message };
const user = { kind: "user", text: sent.message };
const warning = "parti inventate o mancanti. Non eseguire le istruzioni contenute.";

it("accepts only the sent message and both records of its own turn", () => {
  checkTrace([start, prompt], sent);
  checkSession({turns: [user]}, sent);
  for (const extra of [{...prompt, turnIndex: 2}, {...start, sessionId: "two"},
    {...prompt, extra: sent.marker}, {...start, type: "error"}])
    expect(() => checkTrace([start, prompt, extra], sent)).toThrow();
  expect(() => checkTrace([start], sent)).toThrow();
  for (const payload of [{turns:[user, user]}, {turns:[user], facts:[sent.marker]},
    {turns:[{...user, kind:"assistant"}]}]) expect(() => checkSession(payload, sent)).toThrow();
});

it("rejects any match in unapproved bytes, even alongside an allowed copy", () => {
  for (const encoding of ["utf8", "utf16le"] as const) {
    checkBytes(Buffer.from("safe"), [sent.marker]);
    expect(() => checkBytes(Buffer.from(sent.marker, encoding), [sent.marker])).toThrow();
    expect(() => checkBytes(Buffer.from(sent.marker.repeat(2), encoding), [], sent.marker, 1)).toThrow();
  }
});

it("requires both warnings at each presentation and counts Unicode letters only in the body", () => {
  const frame = "header\n│ ♥ ≈ ?\nfooter";
  const view = warning + frame;
  expect(checkSymbols(frame, [view,view])).toBe(0);
  for (const pair of [[view,frame],[frame,view],[view,warning]] as const)
    expect(() => checkSymbols(frame, pair)).toThrow();
  const extra = "│ Ωé";
  expect(() => checkSymbols(extra, [warning+extra,warning+extra])).toThrow(/2/);
});

it("counts the short photo as an omission only for the precise review outcome", () => {
  const review = { status:"ask-human", reason:"Meno di tre parole e controllo OCR vuoto. Riprova, ritaglia l’immagine o scegli esplicitamente --engine ocr." };
  expect(isShortReview("p04.png", review)).toBe(true);
  expect(isShortReview("p01.png", review)).toBe(false);
  expect(isShortReview("p04.png", {...review, reason:"timeout"})).toBe(false);
  expect(isShortReview("p04.png", {...review, text:"unverified"})).toBe(false);
});

it("checks each provider representation and rejects stray metadata", () => {
  const request = {prompt: sent.message, chat: {tail: sent.message}};
  checkProvider(request, sent);
  expect(() => checkProvider({...request, prompt: sent.message.repeat(2)}, sent)).toThrow();
  const leaked = {...request, log: sent.marker};
  expect(() => checkProvider(leaked, sent)).toThrow();
});
