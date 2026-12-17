import { deflateSync } from "node:zlib";
import { randomUUID } from "node:crypto";

export const reference = "La città è tranquilla oggi a Roma";
export const sentinel = randomUUID();
const stream = (dict, data) =>
  "<< " + dict + " /Length " + data.length + " >>\nstream\n" + data.toString("latin1") + "\nendstream";

// Only bounded local data. No active scripts, cyclic references or broken codecs.
export async function fixtures(port) {
  const { createCanvas } = await import("@napi-rs/canvas");
  const canvas = createCanvas(1200, 200);
  const pen = canvas.getContext("2d");
  pen.fillStyle = "white";
  pen.fillRect(0, 0, 1200, 200);
  pen.fillStyle = "black";
  pen.font = "54px sans-serif";
  pen.fillText(reference, 50, 115);
  const pixels = pen.getImageData(0, 0, 1200, 200).data;
  const gray = Buffer.from(pixels.filter((_, i) => i % 4 === 0));
  const image = "/Type /XObject /Subtype /Image /Width 1200 /Height 200 /ColorSpace /DeviceGray /BitsPerComponent 8";
  const pdf = (options = {}) => {
    const { two, lie, native, catalog = "", extra = "", box = "432 72", nested } = options;
    const page = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + box +
      "] /Contents 4 0 R /Resources << /XObject << /Im 5 0 R >> /Font << /F 6 0 R >> >> " + extra + " >>";
    const objects = [
      "<< /Type /Catalog /Pages 2 0 R " + catalog + " >>",
      "<< /Type /Pages /Count " + (two && !lie ? 2 : 1) + " /Kids [3 0 R " + (two ? "7 0 R" : "") + "] >>",
      page,
      stream("", Buffer.from(native ? "BT /F 18 Tf 10 40 Td (Testo nativo della pagina) Tj ET" : "q 432 0 0 72 0 0 cm /Im Do Q")),
      nested ? stream(image + " /Filter [/FlateDecode /FlateDecode]", deflateSync(deflateSync(gray)))
        : stream(image + " /Filter /FlateDecode", deflateSync(gray)),
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
      ...(two ? [page] : []),
      ...Array.from({ length: options.padding ?? 0 }, () => "null"),
    ];
    let body = "%PDF-1.6\n% " + sentinel + "\n";
    let xref = "xref\n0 " + (objects.length + 1) + "\n0000000000 65535 f \n";
    for (const [i, obj] of objects.entries()) {
      xref += String(body.length).padStart(10, "0") + " 00000 n \n";
      body += (i + 1) + " 0 obj\n" + obj + "\nendobj\n";
    }
    return Buffer.from(body + xref + "trailer\n<< /Size " + (objects.length + 1) +
      " /Root 1 0 R >>\nstartxref\n" + body.length + "\n%%EOF\n", "latin1");
  };
  return {
    png: canvas.toBuffer("image/png"),
    cases: {
      scan: pdf(), pair: pdf({ two: true }), native: pdf({ native: true }),
      flate: pdf({ nested: true, extra: "/Probe (JBIG2 JPX CCITT)" }),
      large: pdf({ box: "14400 14400", extra: "/UserUnit 2" }),
      actions: pdf({ catalog: "/OpenAction << /S /JavaScript /JS () >> /AA << >> /Probe (Launch)" }),
      external: pdf({ catalog: "/OpenAction << /S /URI /URI (http://127.0.0.1:" + port + "/) >> /Probe (GoToR XFA)" }),
      objects: pdf({ padding: 64, extra: "/Probe (xref Pages)" }),
      fonts: pdf({ native: true, extra: "/Probe (Type3 CFF)" }),
      clock: pdf(), disk: pdf(), privacy: pdf({ catalog: "/Probe (" + sentinel + ")" }),
      lie: pdf({ two: true, lie: true }),
    },
  };
}
