import { call, op, withBytes } from "./kernel.ts";

/** glTF repeat, clamp to edge and mirrored repeat, two bits for each axis. */
export function wrapping([s, t]: readonly number[] = []): number {
  const axis = (mode?: number) => mode === 33071 ? 1 : mode === 33648 ? 2 : 0;
  return axis(s) + 4 * axis(t);
}

export interface Pixels {
  width: number;
  height: number;
  /** Red, green, blue and alpha, as stored. */
  rgba: Uint8Array;
}

/** Three or four numbers for each pixel. `small` is the same picture a few times narrower, where somebody has it. */
interface Known {
  width: number;
  height: number;
  rgb: Uint8Array;
  small?: { width: number; rgb: Uint8Array };
}

/** The pixels of the files written here, for as long as anyone holds the file. */
const written = new WeakMap<Uint8Array, Known>();

/** Pixels as a PNG: three numbers each, or four with clear ones. The pixels may not be changed after. */
export function png(p: { width: number; height: number; rgb: Uint8Array }): Uint8Array {
  const file = call(op.png, [], withBytes([p.width, p.height, p.rgb.length / (p.width * p.height)], p.rgb)).bytes;
  written.set(file, p);
  return file;
}

/** A square picture painted here, as it goes into a file: a PNG that has lost what nobody sees. `what` says whether it holds colours (0),
 * a finish (1) or bumps (2). A large finish is halved, for which `done` says which pixels are painted. */
export function thin(size: number, what: 0 | 1 | 2, done: Uint8Array, rgb: Uint8Array): Uint8Array {
  const halved = what === 1 && size >= 2048 ? done.length : 0;
  const all = new Int32Array(2 + (halved + rgb.length) / 4);
  const bytes = new Uint8Array(all.buffer);
  all.set([size, what]);
  if (halved) bytes.set(done, 8);
  bytes.set(rgb, 8 + halved);
  const r = call(op.thin, [], all);
  const wide = r.int();
  const end = wide * wide * 3 + r.int();
  const file = r.bytes.slice(wide * wide * 3, end);
  const small = r.int();
  written.set(file, { width: wide, height: wide, rgb: r.bytes.subarray(0, wide * wide * 3), ...(small < wide && { small: { width: small, rgb: r.bytes.subarray(end) } }) });
  return file;
}

/** The pixels of a PNG as they are at hand, three numbers each or four. If at most `most` across will do, it may be a smaller copy, but none that
 * is narrower than halving it as often as needed would make it. */
export function pixelsOf(file: Uint8Array, most = Infinity): { width: number; height: number; each: 3 | 4; data: Uint8Array } {
  const known = written.get(file);
  if (known?.small && known.width > most && known.small.width * 2 > most) return { width: known.small.width, height: known.small.width, each: 3, data: known.small.rgb };
  if (known) return { width: known.width, height: known.height, each: known.rgb.length === known.width * known.height * 4 ? 4 : 3, data: known.rgb };
  const { width, height, rgba } = unpng(file);
  // Unpacked once: a picture is asked about many times.
  written.set(file, { width, height, rgb: rgba });
  return { width, height, each: 4, data: rgba };
}

/** The pixels of a PNG, including packed samples and Adam7 passes. */
export function unpng(file: Uint8Array): Pixels {
  const known = written.get(file);
  if (known) {
    const { width, height, rgb } = known;
    if (rgb.length === width * height * 4) return { width, height, rgba: rgb };
    return { width, height, rgba: opaque(rgb) };
  }
  const r = call(op.unpng, [], withBytes([file.length], file));
  const trouble = r.int();
  if (trouble === 1) throw new Error("This picture is not a PNG.");
  if (trouble) throw new Error("This PNG is damaged or cut short. Save it again.");
  return { width: r.int(), height: r.int(), rgba: r.bytes };
}

/** Three numbers a pixel as four, with nothing clear. */
export function opaque(rgb: Uint8Array): Uint8Array {
  const rgba = new Uint8Array((rgb.length / 3) * 4).fill(255);
  for (let from = 0, to = 0; from < rgb.length; from += 3, to += 4) {
    rgba[to] = rgb[from]!;
    rgba[to + 1] = rgb[from + 1]!;
    rgba[to + 2] = rgb[from + 2]!;
  }
  return rgba;
}
