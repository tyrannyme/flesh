import zlib from "node:zlib";

export interface Pixels {
  width: number;
  height: number;
  /** Red, green, blue and alpha, as stored. */
  rgba: Uint8Array;
}

/** The pixels of the files written here, for as long as anyone holds the file. */
const written = new WeakMap<Uint8Array, { width: number; height: number; rgb: Uint8Array }>();

/** Pixels as a PNG: three numbers each, or four with clear ones. The pixels may not be changed after. `rows` are the same pixels the
 * way the file holds them, where the kernel has made them already. */
export function png(p: { width: number; height: number; rgb: Uint8Array }, rows?: Uint8Array): Uint8Array {
  const each = p.rgb.length / (p.width * p.height);
  const line = p.width * each;
  const raw = rows ?? new Uint8Array((line + 1) * p.height);
  for (let y = 0; y < p.height && !rows; y++) {
    const to = y * (line + 1);
    // Each row as its difference from the one above, which packs a smooth picture best for the time it takes.
    raw[to] = y ? 2 : 0;
    for (let x = 0; x < line; x++) raw[to + 1 + x] = p.rgb[y * line + x]! - (y ? p.rgb[(y - 1) * line + x]! : 0);
  }
  const chunk = (name: string, data: Uint8Array) => {
    const out = Buffer.alloc(data.length + 12);
    out.writeUInt32BE(data.length, 0);
    out.write(name, 4, "latin1");
    out.set(data, 8);
    out.writeUInt32BE(zlib.crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(p.width, 0);
  head.writeUInt32BE(p.height, 4);
  head.set([8, each === 4 ? 6 : 2, 0, 0, 0], 8);
  const file = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head),
    chunk("IDAT", zlib.deflateSync(raw, { level: 3 })),
    chunk("IEND", new Uint8Array()),
  ]);
  written.set(file, p);
  return file;
}

/** The pixels of a PNG as they are at hand, three numbers each or four. */
export function pixelsOf(file: Uint8Array): { width: number; height: number; each: 3 | 4; data: Uint8Array } {
  const known = written.get(file);
  if (known) return { width: known.width, height: known.height, each: known.rgb.length === known.width * known.height * 4 ? 4 : 3, data: known.rgb };
  const { width, height, rgba } = unpng(file);
  return { width, height, each: 4, data: rgba };
}

/** The pixels of a PNG, 8 or 16 bits deep. */
export function unpng(file: Uint8Array): Pixels {
  const known = written.get(file);
  if (known) {
    const { width, height, rgb } = known;
    if (rgb.length === width * height * 4) return { width, height, rgba: rgb };
    const rgba = new Uint8Array(width * height * 4).fill(255);
    for (let from = 0, to = 0; from < rgb.length; from += 3, to += 4) {
      rgba[to] = rgb[from]!;
      rgba[to + 1] = rgb[from + 1]!;
      rgba[to + 2] = rgb[from + 2]!;
    }
    return { width, height, rgba };
  }
  const head = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (head.getUint32(0) !== 0x89504e47) throw new Error("This picture is not a PNG.");
  let [width, height, depth, kind] = [0, 0, 0, 0];
  let palette = new Uint8Array();
  let clear = new Uint8Array();
  const packed: Uint8Array[] = [];
  for (let at = 8; at < file.length; ) {
    const n = head.getUint32(at);
    const name = String.fromCharCode(...file.subarray(at + 4, at + 8));
    const body = file.subarray(at + 8, at + 8 + n);
    if (name === "IHDR") {
      [width, height, depth, kind] = [head.getUint32(at + 8), head.getUint32(at + 12), body[8]!, body[9]!];
      if (body[12] || (depth !== 8 && depth !== 16)) throw new Error(`This PNG is ${body[12] ? "interlaced" : `${depth} bits deep`}, which can't be read yet.`);
    } else if (name === "PLTE") palette = body.slice();
    else if (name === "tRNS") clear = body.slice();
    else if (name === "IDAT") packed.push(body);
    at += n + 12;
  }
  const raw = zlib.inflateSync(Buffer.concat(packed));
  const parts = [1, 0, 3, 1, 2, 0, 4][kind]!;
  const step = (parts * depth) / 8;
  const line = width * step;
  const rgba = new Uint8Array(width * height * 4);
  let above = new Uint8Array(line);
  for (let y = 0; y < height; y++) {
    const how = raw[y * (line + 1)]!;
    const row = new Uint8Array(raw.subarray(y * (line + 1) + 1, (y + 1) * (line + 1)));
    for (let x = 0; x < line; x++) {
      const a = x >= step ? row[x - step]! : 0;
      const b = above[x]!;
      const c = x >= step ? above[x - step]! : 0;
      const p = a + b - c;
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
      row[x]! += how === 1 ? a : how === 2 ? b : how === 3 ? (a + b) >> 1 : how === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) : 0;
    }
    for (let x = 0; x < width; x++) {
      const at = (k: number) => row[x * step + (k * depth) / 8]!;
      const to = (y * width + x) * 4;
      if (kind === 3) rgba.set([palette[at(0) * 3]!, palette[at(0) * 3 + 1]!, palette[at(0) * 3 + 2]!, clear[at(0)] ?? 255], to);
      else if (kind === 0 || kind === 4) rgba.set([at(0), at(0), at(0), kind === 4 ? at(1) : 255], to);
      else rgba.set([at(0), at(1), at(2), kind === 6 ? at(3) : 255], to);
    }
    above = row;
  }
  return { width, height, rgba };
}
