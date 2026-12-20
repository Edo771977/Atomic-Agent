import { crc32 } from "node:zlib";

export const IMAGE_BYTES = 10 * 1024 * 1024;
export const IMAGE_MS = 30_000;
export const unsupportedImage = "Formato non ancora supportato o non verificabile. Scegli un’immagine PNG o JPEG statica.";
export const smallerImage = "Scegli un’immagine più piccola (10 MiB, 20 megapixel, 8192 pixel per lato).";
export const installOcr = "Installa manualmente Tesseract con i dati ita o eng e riprova.";

type Dimensions = { width: number; height: number };
type PrimaryImage = Dimensions & { end: number };
const signature = Buffer.from("89504e470d0a1a0a", "hex");

export function primaryImage(bytes: Buffer, ext: string): PrimaryImage | undefined {
  return ext === ".png" ? pngSize(bytes) : ext === ".jpg" || ext === ".jpeg" ? jpegSize(bytes) : undefined;
}

/** Walk container boundaries, without inflating pixel data or trusting a suffix. */
export function inspectImage(bytes: Buffer, ext: string): PrimaryImage | string {
  const size = primaryImage(bytes, ext);
  if (!size || !size.width || !size.height) return unsupportedImage;
  if (size.width > 8192 || size.height > 8192 || size.width * size.height > 20_000_000) return smallerImage;
  return size;
}

function pngSize(b: Buffer): PrimaryImage | undefined {
  if (!b.subarray(0, 8).equals(signature)) return;
  let dimensions: Dimensions | undefined, pixels = false;
  for (let at = 8; at + 12 <= b.length;) {
    const length = b.readUInt32BE(at), end = at + 8 + length;
    if (end + 4 > b.length || crc32(b.subarray(at + 4, end)) !== b.readUInt32BE(end)) return;
    const type = b.toString("latin1", at + 4, at + 8);
    if (type === "IHDR") {
      if (dimensions || length !== 13 || b[at + 18] || b[at + 19] || b[at + 20]! > 1) return;
      const depth = b[at + 16]!, color = b[at + 17]!;
      if (![0, 2, 3, 4, 6].includes(color) || ![1, 2, 4, 8, 16].includes(depth)
          || (color === 3 && depth === 16) || (color !== 0 && color !== 3 && depth < 8)) return;
      dimensions = { width: b.readUInt32BE(at + 8), height: b.readUInt32BE(at + 12) };
    } else if (!dimensions || ["acTL", "fcTL", "fdAT"].includes(type)) return;
    else if (type === "IDAT" && length) pixels = true;
    else if (type === "IEND") return pixels && !length ? { ...dimensions, end: end + 4 } : undefined;
    at = end + 4;
  }
}

// Skip APP/EXIF by length and entropy data by marker. Progressive scans may
// repeat SOS, never SOF. Only a top-level EOI after SOS ends the primary image.
function jpegSize(b: Buffer): PrimaryImage | undefined {
  if (b[0] !== 0xff || b[1] !== 0xd8) return;
  let dimensions: Dimensions | undefined, scan = false, started = false;
  for (let at = 2; at < b.length;) {
    if (scan) {
      at = b.indexOf(0xff, at);
      if (at < 0) return;
    }
    if (b[at] !== 0xff) return;
    while (b[at] === 0xff) at++;
    const marker = b[at++]!;
    if (scan && (marker === 0 || (marker >= 0xd0 && marker <= 0xd7))) continue;
    if (marker === 0xd9) return started && dimensions ? { ...dimensions, end: at } : undefined;
    if (marker < 0xc0 || (marker >= 0xd0 && marker <= 0xd8) || marker === 0xdc || at + 2 > b.length) return;
    const length = b.readUInt16BE(at);
    if (length < 2 || at + length > b.length) return;
    if (marker < 0xd0 && marker !== 0xc4 && marker !== 0xcc) {
      if (dimensions || ![0xc0, 0xc1, 0xc2].includes(marker) || length < 11 ||
          b[at + 2] !== 8 || length !== 8 + 3 * b[at + 7]!) return;
      dimensions = { width: b.readUInt16BE(at + 5), height: b.readUInt16BE(at + 3) };
    }
    scan = marker === 0xda;
    if (scan) {
      if (!dimensions || length < 8 || length !== 6 + 2 * b[at + 2]!) return;
      started = true;
    }
    at += length;
  }
}
