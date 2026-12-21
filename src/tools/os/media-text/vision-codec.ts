import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { isSea } from "node:sea";

// pdfjs-dist's native codec is optional, including at compile time. Keep
// its small buffer-only interface here so an OCR-only build needs no addon.
type Image = { width: number; height: number };
type Codec = {
  loadImage(input: Buffer): Promise<Image>;
  createCanvas(width: number, height: number): {
    getContext(type: "2d"): {
      fillStyle: string;
      fillRect(x: number, y: number, width: number, height: number): void;
      drawImage(image: Image, x: number, y: number, width: number, height: number): void;
    };
    encode(format: "png"): Promise<Buffer>;
  };
};

export async function loadVisionCodec(): Promise<Codec> {
  const name = "@napi-rs/canvas";
  if (process.platform === "win32" && process.arch === "x64" && isSea()) {
    // Resolve only the private codec shipped with this executable.
    const pkg = join(dirname(process.execPath), "vendor", "vision", "node_modules", name);
    return createRequire(import.meta.url)(pkg) as Codec;
  }
  return import(name);
}
