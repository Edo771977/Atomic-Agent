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
  return import(name);
}
