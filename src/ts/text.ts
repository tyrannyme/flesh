import fs from "node:fs";
import path from "node:path";
import { type Flat, join, slab, type Shape } from "./shape.ts";

// Reads the outlines out of a TrueType font, as the public OpenType specification lays them out: `cmap` for which glyph a letter
// is, `glyf` and `loca` for its curves, `hmtx` and `kern` for how far apart letters stand.

interface Face {
  /** Of a capital, in the font's own units. */
  tall: number;
  line: number;
  glyph(letter: string): number;
  outlines(glyph: number, steps: number): Flat[][];
  ahead(glyph: number): number;
  closer(a: number, b: number): number;
}

function open(bytes: Uint8Array, name: string): Face {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number) => d.getUint16(at);
  const i16 = (at: number) => d.getInt16(at);
  const tables = new Map<string, number>();
  if (bytes.length < 12 || ![0x00010000, 0x74727565].includes(d.getUint32(0))) throw new Error(`text: ${name} is not a TrueType font. Use a .ttf file.`);
  for (let k = 0; k < u16(4); k++) tables.set(String.fromCharCode(...bytes.subarray(12 + k * 16, 16 + k * 16)), d.getUint32(20 + k * 16));
  const table = (tag: string) => {
    const at = tables.get(tag);
    if (at === undefined) throw new Error(`text: ${name} has no outlines of the TrueType kind. Use another .ttf file.`);
    return at;
  };
  const [head, hhea, hmtx, loca, glyf, cmap] = ["head", "hhea", "hmtx", "loca", "glyf", "cmap"].map(table) as [number, number, number, number, number, number];
  const long = i16(head + 50) === 1;
  const wide = u16(hhea + 34);
  const where = (g: number) => glyf + (long ? d.getUint32(loca + g * 4) : u16(loca + g * 2) * 2);

  // The widest table of characters there is.
  let chars = 0;
  for (let k = 0; k < u16(cmap + 2); k++) {
    const at = cmap + d.getUint32(cmap + 8 + k * 8);
    const kind = u16(at);
    if (kind === 12 || (kind === 4 && (!chars || u16(chars) !== 12))) chars = at;
  }
  const find = (code: number): number => {
    if (!chars) return 0;
    if (u16(chars) === 12) {
      for (let k = 0, at = chars + 16; k < d.getUint32(chars + 12); k++, at += 12)
        if (code >= d.getUint32(at) && code <= d.getUint32(at + 4)) return d.getUint32(at + 8) + code - d.getUint32(at);
      return 0;
    }
    const twice = u16(chars + 6);
    for (let k = 0; k < twice; k += 2) {
      if (code > u16(chars + 14 + k)) continue;
      const first = u16(chars + 16 + twice + k);
      if (code < first) return 0;
      const step = u16(chars + 16 + twice * 2 + k);
      const at = chars + 16 + twice * 3 + k;
      if (!u16(at)) return (code + step) & 0xffff;
      const g = u16(at + u16(at) + (code - first) * 2);
      return g ? (g + step) & 0xffff : 0;
    }
    return 0;
  };

  function outlines(g: number, steps: number, depth = 0): Flat[][] {
    let at = where(g);
    if (where(g + 1) === at || depth > 6) return [];
    const count = i16(at);
    at += 10;
    if (count < 0) {
      // Made of other glyphs, each moved and scaled.
      const all: Flat[][] = [];
      for (let more = true; more; ) {
        const flags = u16(at);
        const part = u16(at + 2);
        at += 4;
        const both = flags & 1;
        const [x, y] = flags & 2 ? (both ? [i16(at), i16(at + 2)] : [d.getInt8(at), d.getInt8(at + 1)]) : [0, 0];
        at += both ? 4 : 2;
        const f = () => i16((at += 2) - 2) / 16384;
        let [a, b, c, e] = [1, 0, 0, 1];
        if (flags & 8) a = e = f();
        else if (flags & 64) [a, e] = [f(), f()];
        else if (flags & 128) [a, b, c, e] = [f(), f(), f(), f()];
        for (const o of outlines(part, steps, depth + 1)) all.push(o.map(([px, py]): Flat => [a * px + c * py + x!, b * px + e * py + y!]));
        more = !!(flags & 32);
      }
      return all;
    }
    const ends = Array.from({ length: count }, (_, k) => u16(at + k * 2));
    at += count * 2;
    at += 2 + u16(at);
    const total = ends.length ? ends.at(-1)! + 1 : 0;
    const flags: number[] = [];
    while (flags.length < total) {
      const f = bytes[at++]!;
      flags.push(f);
      if (f & 8) for (let n = bytes[at++]!; n > 0; n--) flags.push(f);
    }
    const axis = (short: number, same: number) => {
      let x = 0;
      return flags.map((f) => {
        if (f & short) x += f & same ? bytes[at++]! : -bytes[at++]!;
        else if (!(f & same)) x += i16((at += 2) - 2);
        return x;
      });
    };
    const xs = axis(2, 16);
    const ys = axis(4, 32);
    return ends.map((end, k) => {
      const first = k ? ends[k - 1]! + 1 : 0;
      const n = end - first + 1;
      const p = (i: number) => ({ x: xs[first + (i % n)]!, y: ys[first + (i % n)]!, on: !!(flags[first + (i % n)]! & 1) });
      const out: Flat[] = [];
      // Between two points off the curve lies one on it, halfway.
      for (let i = 0; i < n; i++) {
        const b = p(i);
        if (b.on) {
          out.push([b.x, b.y]);
          continue;
        }
        const a = p(i + n - 1);
        const c = p(i + 1);
        const from = a.on ? a : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const to = c.on ? c : { x: (c.x + b.x) / 2, y: (c.y + b.y) / 2 };
        for (let s = a.on ? 1 : 0; s < steps; s++) {
          const t = s / steps;
          const u = 1 - t;
          out.push([u * u * from.x + 2 * u * t * b.x + t * t * to.x, u * u * from.y + 2 * u * t * b.y + t * t * to.y]);
        }
      }
      return out.filter(([x, y], i) => {
        const [px, py] = out[(i + out.length - 1) % out.length]!;
        return x !== px || y !== py;
      });
    });
  }

  const pairs = new Map<number, number>();
  const kern = tables.get("kern");
  if (kern !== undefined && u16(kern) === 0 && u16(kern + 2) > 0 && u16(kern + 8) >> 8 === 0)
    for (let k = 0, at = kern + 18; k < u16(kern + 10); k++, at += 6) pairs.set(u16(at) * 65536 + u16(at + 2), i16(at + 4));
  const h = outlines(find(72), 1).flat().map(([, y]) => y);
  return {
    tall: h.length ? Math.max(...h) - Math.min(...h) : u16(head + 18) * 0.7,
    line: i16(hhea + 4) - i16(hhea + 6) + i16(hhea + 8),
    glyph: (letter) => find(letter.codePointAt(0)!),
    outlines,
    ahead: (g) => u16(hmtx + Math.min(g, wide - 1) * 4),
    closer: (a, b) => pairs.get(a * 65536 + b) ?? 0,
  };
}

let folder: string | undefined = ".";
/** Fonts named in a script are looked for beside it. A script that is in no folder has only the built-in one. */
export const beside = (dir: string | undefined): void => void (folder = dir);
const faces = new Map<string, Face>();
/** Sets the font used when a script names none. A page has no files, so it brings the bytes. */
export const face = (bytes: Uint8Array): void => void faces.set("", open(bytes, "the font"));
function facing(font: string | undefined): Face {
  if (font !== undefined && folder === undefined) throw new Error(`text: this script is not in a folder, so it can't read ${font}. Leave the font out for the built-in one.`);
  const file = font === undefined ? "" : path.resolve(folder!, font);
  let found = faces.get(file);
  if (!found) {
    if (file && !fs.existsSync(file)) throw new Error(`text: there is no font at ${font}. Give the path of a .ttf file, or leave it out for the built-in one.`);
    faces.set(file, (found = open(fs.readFileSync(file || new URL("../fonts/letters.ttf", import.meta.url)), font ?? "the font")));
  }
  return found;
}

const area = (o: Flat[]) => o.reduce((sum, [x, y], i) => sum + x * o[(i + 1) % o.length]![1] - o[(i + 1) % o.length]![0] * y, 0) / 2;
const inside = ([x, y]: Flat, o: Flat[]) =>
  o.reduce((odd, [ax, ay], i) => {
    const [bx, by] = o[(i + 1) % o.length]!;
    return ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !odd : odd;
  }, false);

/** Letters with depth, read from the front. `height` is that of a capital. `\n` starts a new line. */
export function text(words: string, height: number, depth: number, options: { font?: string; spacing?: number; steps?: number } = {}): Shape {
  if (typeof words !== "string" || !words.trim()) throw new Error("text: there are no letters to make. Write text(\"BREAD\", 0.1, 0.02).");
  if (!(height > 0) || !(depth > 0)) throw new Error("text: height and depth have to be more than 0: text(\"BREAD\", 0.1, 0.02).");
  const f = facing(options.font);
  const k = height / f.tall;
  const steps = Math.max(1, Math.round(options.steps ?? 6));
  const letters: Shape[] = [];
  words.split("\n").forEach((line, row) => {
    const glyphs = [...line].map((letter) => {
      const g = f.glyph(letter);
      if (!g) throw new Error(`text: the font has no "${letter}".`);
      return g;
    });
    let x = 0;
    const places = glyphs.map((g, i) => {
      const at = x + (i ? f.closer(glyphs[i - 1]!, g) : 0);
      x = at + f.ahead(g) + (options.spacing ?? 0) / k;
      return at;
    });
    const across = x - (options.spacing ?? 0) / k;
    glyphs.forEach((g, i) => {
      const all = f.outlines(g, steps).map((o) => o.map(([px, py]): Flat => [(px + places[i]! - across / 2) * k, (py - row * f.line) * k]));
      if (!all.length) return;
      // Solid outlines run one way round and holes the other. The largest one is solid.
      const sizes = all.map(area);
      const way = Math.sign(sizes.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a)));
      const holes = all.filter((_, j) => Math.sign(sizes[j]!) === -way);
      all.forEach((o, j) => {
        if (Math.sign(sizes[j]!) !== way) return;
        const solid = slab(way > 0 ? o : [...o].reverse(), depth);
        const cuts = holes.filter((h) => inside(h[0]!, o)).map((h) => slab(way > 0 ? [...h].reverse() : h, depth * 2));
        letters.push(cuts.length ? solid.cut(...cuts) : solid);
      });
    });
  });
  if (!letters.length) throw new Error("text: there are no letters to make, only spaces.");
  const whole = join(...letters);
  const [mx, my] = whole.middle;
  return whole.at(-mx, -my, 0).pivot(0, 0, 0);
}
