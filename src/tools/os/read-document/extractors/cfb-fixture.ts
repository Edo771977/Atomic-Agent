// ------------------------------------------------------------------------
// Minimal MS-CFB writer (version 3, 512-byte sectors), test-only. Streams
// under 4096 bytes go to the mini stream, larger ones to regular sectors,
// so both read paths are exercised. Siblings are chained through `right`
// links rather than balanced as a red-black tree: readers do not depend
// on the balancing, only on the links.
// ------------------------------------------------------------------------

export type Node = { name: string; data: Buffer } | { name: string; children: Node[] };

export const SECTOR = 512;
const MINI = 64;
export const CUTOFF = 4096;
const END = 0xfffffffe;
export const FREE = 0xffffffff;
const NONE = 0xffffffff;

interface FlatEntry {
  name: string;
  type: 1 | 2 | 5;
  data?: Buffer;
  child: number;
  right: number;
  start: number;
  size: number;
}

interface Built {
  buffer: Buffer;
  dirStart: number;
}

export function buildCfb(children: Node[], sectorSize = SECTOR): Built {
  const entries: FlatEntry[] = [
    { name: "Root Entry", type: 5, child: NONE, right: NONE, start: END, size: 0 },
  ];
  const addChildren = (parent: number, nodes: Node[]) => {
    let prev = -1;
    for (const node of nodes) {
      const idx = entries.length;
      entries.push({
        name: node.name,
        type: "data" in node ? 2 : 1,
        data: "data" in node ? node.data : undefined,
        child: NONE,
        right: NONE,
        start: END,
        size: "data" in node ? node.data.length : 0,
      });
      if (prev === -1) entries[parent]!.child = idx;
      else entries[prev]!.right = idx;
      prev = idx;
      if (!("data" in node)) addChildren(idx, node.children);
    }
  };
  addChildren(0, children);

  // Mini stream layout.
  const miniChunks: Buffer[] = [];
  const miniFat: number[] = [];
  const big: FlatEntry[] = [];
  for (const e of entries) {
    if (e.type !== 2 || !e.data || e.data.length === 0) continue;
    if (e.data.length >= CUTOFF) {
      big.push(e);
      continue;
    }
    const n = Math.ceil(e.data.length / MINI);
    e.start = miniFat.length;
    for (let i = 0; i < n; i++) miniFat.push(i === n - 1 ? END : miniFat.length + 1);
    const padded = Buffer.alloc(n * MINI);
    e.data.copy(padded);
    miniChunks.push(padded);
  }
  const miniStream = Buffer.concat(miniChunks);

  const dirSectors = Math.ceil((entries.length * 128) / sectorSize);
  const miniFatSectors = Math.ceil((miniFat.length * 4) / sectorSize);
  const miniStreamSectors = Math.ceil(miniStream.length / sectorSize);
  const bigSectors = big.map((e) => Math.ceil(e.data!.length / sectorSize));
  const payload = dirSectors + miniFatSectors + miniStreamSectors + bigSectors.reduce((a, b) => a + b, 0);
  let fatSectors = 1;
  while (fatSectors * (sectorSize / 4) < payload + fatSectors) fatSectors++;
  if (fatSectors > 109) throw new Error("fixture exceeds the header FAT capacity");

  const fat: number[] = [];
  for (let i = 0; i < fatSectors; i++) fat.push(0xfffffffd);
  const run = (count: number): number => {
    if (count === 0) return END;
    const start = fat.length;
    for (let i = 0; i < count; i++) fat.push(i === count - 1 ? END : fat.length + 1);
    return start;
  };
  const dirStart = run(dirSectors);
  const miniFatStart = run(miniFatSectors);
  const miniStreamStart = run(miniStreamSectors);
  big.forEach((e, i) => {
    e.start = run(bigSectors[i]!);
  });
  entries[0]!.start = miniStream.length > 0 ? miniStreamStart : END;
  entries[0]!.size = miniStream.length;

  const sectors = fat.length;
  const out = Buffer.alloc(sectorSize * (sectors + 1));
  const at = (id: number) => (id + 1) * sectorSize;

  // Header.
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(out, 0);
  out.writeUInt16LE(0x3e, 0x18);
  out.writeUInt16LE(sectorSize === 4096 ? 4 : 3, 0x1a);
  out.writeUInt16LE(0xfffe, 0x1c);
  out.writeUInt16LE(sectorSize === 4096 ? 12 : 9, 0x1e);
  out.writeUInt16LE(6, 0x20);
  out.writeUInt32LE(fatSectors, 0x2c);
  out.writeUInt32LE(dirStart, 0x30);
  out.writeUInt32LE(CUTOFF, 0x38);
  out.writeUInt32LE(miniFatStart, 0x3c);
  out.writeUInt32LE(miniFatSectors, 0x40);
  out.writeUInt32LE(END, 0x44);
  out.writeUInt32LE(0, 0x48);
  for (let i = 0; i < 109; i++) out.writeUInt32LE(i < fatSectors ? i : FREE, 0x4c + i * 4);

  // FAT.
  for (let i = 0; i < fatSectors * (sectorSize / 4); i++) {
    out.writeUInt32LE(i < fat.length ? fat[i]! : FREE, sectorSize + i * 4);
  }
  // Directory.
  entries.forEach((e, i) => {
    const off = at(dirStart) + i * 128;
    const name = Buffer.from(`${e.name}\0`, "utf16le");
    name.copy(out, off);
    out.writeUInt16LE(name.length, off + 0x40);
    out[off + 0x42] = e.type;
    out[off + 0x43] = 1;
    out.writeUInt32LE(NONE, off + 0x44);
    out.writeUInt32LE(e.right, off + 0x48);
    out.writeUInt32LE(e.child, off + 0x4c);
    out.writeUInt32LE(e.start, off + 0x74);
    out.writeUInt32LE(e.size, off + 0x78);
  });
  for (let i = entries.length; i < dirSectors * (sectorSize / 128); i++) {
    const off = at(dirStart) + i * 128;
    out.writeUInt32LE(NONE, off + 0x44);
    out.writeUInt32LE(NONE, off + 0x48);
    out.writeUInt32LE(NONE, off + 0x4c);
  }
  // Mini FAT, mini stream, big streams.
  miniFat.forEach((v, i) => out.writeUInt32LE(v, at(miniFatStart) + i * 4));
  for (let i = miniFat.length; i < miniFatSectors * (sectorSize / 4); i++) {
    out.writeUInt32LE(FREE, at(miniFatStart) + i * 4);
  }
  miniStream.copy(out, at(miniStreamStart));
  for (const e of big) e.data!.copy(out, at(e.start));

  return { buffer: out, dirStart };
}
