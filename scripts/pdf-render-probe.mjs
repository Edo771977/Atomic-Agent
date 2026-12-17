import { connect } from "node:net";
import { readFileSync, writeFileSync } from "node:fs";

if (process.env.ATOMIC_AGENT_PDF_PROBE !== "1") process.exit(2);

const [mode, control, port] = process.argv.slice(2);
const data = new Uint8Array(readFileSync(0));
let outcome = "before", png, pages, pixels, socket, write;
try {
  if (control === "disk") {
    try { writeFileSync("test.tmp", "ok", { flag: "wx" }); write = true; }
    catch (e) { if (e.code !== "ERR_ACCESS_DENIED") throw e; write = false; }
    socket = await new Promise(resolve => {
      try {
        const s = connect(+port, "127.0.0.1");
        s.once("connect", () => { s.destroy(); resolve("connected"); });
        s.once("error", err => resolve(err.code));
      } catch (e) { resolve(e.code); }
    });
  }
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data, disableFontFace: true, useSystemFonts: false,
    isEvalSupported: false, verbosity: 0, enableXfa: false });
  try {
    const doc = await task.promise;
    pages = doc.numPages;
    if (pages === 1) {
      const page = await doc.getPage(1);
      const viewport = page.getViewport({ scale: 200 / 72 });
      const w = Math.ceil(viewport.width), h = Math.ceil(viewport.height);
      pixels = w * h;
      if (w > 0 && h > 0 && Number.isSafeInteger(pixels) && pixels <= 40_000_000) {
        if (mode === "b") outcome = "admitted";
        else {
          outcome = "during";
          const { createCanvas } = await import("@napi-rs/canvas");
          const canvas = createCanvas(w, h);
          await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
          png = canvas.toBuffer("image/png").toString("base64");
          outcome = "rendered";
        }
      }
    }
  } finally { await task.destroy(); }
} catch (error) {
  // Do not forward parser diagnostics to the report.
  if (!pages) outcome = "error";
}
const { maxRSS, userCPUTime, systemCPUTime } = process.resourceUsage();
if (control === "clock") setTimeout(() => {}, 4000);
process.stdout.write(JSON.stringify({ outcome, pages, pixels, socket, write, png: control === "clock" ? undefined : png,
  rss: maxRSS, cpu: (userCPUTime + systemCPUTime) / 1000 }) + "\n");
