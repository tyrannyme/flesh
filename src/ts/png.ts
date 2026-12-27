import { call, op, withBytes } from "./kernel.ts";

export interface Pixels {
  width: number;
  height: number;
  /** Red, green, blue and alpha, as stored. */
  rgba: Uint8Array;
}

/** The pixels of the files written here, for as long as anyone holds the file. */
const written = new WeakMap<Uint8Array, { width: number; height: number; rgb: Uint8Array }>();

/** Pixels as a PNG: three numbers each, or four with clear ones. The pixels may not be changed after. `file` is that PNG where the
 * kernel has made it already. */
export function png(p: { width: number; height: number; rgb: Uint8Array }, file?: Uint8Array): Uint8Array {
  file ??= call(op.png, [], withBytes([p.width, p.height, p.rgb.length / (p.width * p.height)], p.rgb)).bytes;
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
  const r = call(op.unpng, [], withBytes([file.length], file));
  const trouble = r.int();
  if (trouble === 1) throw new Error("This picture is not a PNG.");
  if (trouble === 2 || trouble === 3) throw new Error(`This PNG is ${trouble === 2 ? "interlaced" : `${r.int()} bits deep`}, which can't be read yet. Save it with 8 bits and not interlaced.`);
  if (trouble) throw new Error("This PNG is damaged or cut short. Save it again.");
  return { width: r.int(), height: r.int(), rgba: r.bytes };
}
