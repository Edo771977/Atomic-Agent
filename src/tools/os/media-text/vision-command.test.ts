import { expect, it } from "vitest";
import { createCanvas } from "@napi-rs/canvas";
import { inspectImage } from "./media-text-image.js";
import { visionPixels, visionFrame } from "./vision-command.js";

it.each([13,1601])("recodes only pixels at width %i", async width => {
  const jpeg = createCanvas(width,10).toBuffer("image/jpeg");
  const metadata = Buffer.from("Exif\0\0PIXEL_SENTINEL");
  const input = Buffer.concat([jpeg.subarray(0,2),Buffer.of(255,225,0,metadata.length+2),metadata,jpeg.subarray(2)]);
  const pixels = await visionPixels(input,".jpg");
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
