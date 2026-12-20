import { expect, it, vi } from "vitest";
import { crc32 } from "node:zlib";
const codec = vi.hoisted(() => vi.fn());
vi.mock("./vision-codec.js", () => ({ loadVisionCodec: codec }));
import { inspectImage } from "./media-text-image.js";
import { visionPixels, visionFrame } from "./vision-command.js";

it.each([13,1601])("recodes only pixels at width %i", async width => {
  const jpeg = Buffer.from("ffd8ffc0000b08000a000001011100ffda0008010100003f0001ffd9", "hex");
  jpeg.writeUInt16BE(width, 9);
  let full!: Buffer;
  const drawImage = vi.fn();
  const chunk = (name:string, bytes:Buffer) => {
    const data = Buffer.alloc(12+bytes.length);
    data.writeUInt32BE(bytes.length);
    data.write(name,4);
    bytes.copy(data,8);
    data.writeUInt32BE(crc32(data.subarray(4,-4)),data.length-4);
    return data;
  };
  codec.mockResolvedValue({
    loadImage: async () => ({width,height:10}),
    createCanvas: (w:number,h:number) => ({
      getContext: () => ({drawImage,fillRect:vi.fn()}),
      encode: async () => {
        const hdr = Buffer.alloc(13);
        hdr.writeUInt32BE(w); hdr.writeUInt32BE(h,4); hdr[8]=8; hdr[9]=2;
        return full = Buffer.concat([Buffer.from("89504e470d0a1a0a","hex"),chunk("IHDR",hdr),
          chunk("eXIf",metadata),chunk("IDAT",Buffer.of(1)),chunk("IEND",Buffer.alloc(0))]);
      },
    }),
  });
  const metadata = Buffer.from("Exif\0\0PIXEL_SENTINEL");
  const input = Buffer.concat([jpeg.subarray(0,2),Buffer.of(255,225,0,metadata.length+2),metadata,jpeg.subarray(2)]);
  const pixels = await visionPixels(input,".jpg");
  expect(full.every(byte => byte === 0)).toBe(true);
  expect(drawImage).toHaveBeenCalledWith(expect.anything(),0,0,Math.min(width,1600),10);
  expect(inspectImage(pixels,".png")).toMatchObject({width:Math.min(width,1600)});
  expect(pixels.includes(metadata)).toBe(false);
  expect(pixels.includes("PIXEL_SENTINEL")).toBe(false);
});
it.each([16383,16384,16385])("respects whole framed lines at %i bytes", bytes => {
  const start = "😀\u202e\u001b[31m\n<<<END>>>\n";
  const size = Buffer.byteLength(visionFrame(start+"x").text)-1;
  const result = visionFrame(start+"x".repeat(bytes-size));
  expect(result.incomplete).toBe(bytes>16384);
  expect(Buffer.byteLength(result.text)).toBe(bytes>16384 ? Buffer.byteLength(visionFrame(start.trim()).text) : bytes);
  expect(result.text).not.toMatch(/[\u202e\u001b]/);
  expect(result.text).toContain("│ <<<END>>>");
});

it("wipes the complete PNG when chunk parsing fails", async () => {
  const full = Buffer.alloc(9, 42);
  codec.mockResolvedValueOnce({
    loadImage: async () => ({width:1,height:10}),
    createCanvas: () => ({getContext: () => ({drawImage:vi.fn(),fillRect:vi.fn()}), encode: async () => full}),
  });
  const input = Buffer.from("ffd8ffc0000b08000a000101011100ffda0008010100003f0001ffd9", "hex");
  await expect(visionPixels(input,".jpg")).rejects.toThrow(RangeError);
  expect(full.every(byte => byte === 0)).toBe(true);
});
