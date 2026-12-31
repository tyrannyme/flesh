import { call, maths, MATERIAL, op } from "./kernel.ts";
import { join, lined, linear, materials, Shape, type Color, type Material, type Point, type Texture } from "./shape.ts";
import type { Part } from "./glb.ts";
import { pixelsOf } from "./png.ts";
import { cross, unit } from "./spin.ts";

const pow = maths("pow");
const everything = (parts: Part[]): Shape[] => parts.flatMap((p) => [...(p.shape ? [lined(p.shape)] : []), ...everything(p.parts)]);

/** The front three-quarter view, the side, the back three-quarter view and one from above. */
export const FOUR: Point[] = [[0.62, 0.38, 1], [1, 0.12, 0.001], [-0.62, 0.38, -1], [-0.35, 1.5, 0.75]];

/** A texture the way the kernel takes it, at most `most` across if that is at hand: its size, how many numbers a pixel has, whether it has
 * hard pixels or cuts something out, and its bytes. */
function pixels(t: Texture, cuts: boolean, most: number): Int32Array[] {
  const { width, height, each, data } = pixelsOf(t.png, cuts ? Infinity : most);
  const facts = Int32Array.of(width, height, each, (t.hard ? 1 : 0) + (cuts && each === 4 ? 4 : 0));
  const whole = data.length % 4 === 0 && data.byteOffset % 4 === 0;
  const bytes = whole ? data : new Uint8Array(Math.ceil(data.length / 4) * 4);
  if (!whole) bytes.set(data);
  return [facts, new Int32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4)];
}

/** Whether a texture has clear pixels. */
function clear(t: Texture): boolean {
  return clearness(t) > 0;
}
/** How much light goes through a picture on the whole, 0 to 1. */
function clearness(t: Texture): number {
  const { each, data } = pixelsOf(t.png);
  let sum = 0;
  if (each === 4) for (let at = 3; at < data.length; at += 4) sum += 255 - data[at]!;
  return each === 4 ? sum / (255 * (data.length / 4)) : 0;
}

/** A camera of its own: where it stands, what it looks at, and how wide it sees, as a share of the distance. A narrow one far away draws
 * without perspective. */
export interface Camera { at: Point; to: Point; wide: number }

/** The light of a drawing: a lamp at `key` that throws one shade with a hard edge, which starts at the cosine `edge`, and `rims`, lights from the side that
 * draw a bright edge `wide` metres broad where nothing stands within `gap` metres behind it. All ways are as the camera has them: right, up and toward it.
 * `shade` is what a colour is multiplied by in the shade, on the left and on the right of a form. */
export interface Show { key: Point; edge?: number; soft?: number; shade?: [left: Color, right: Color]; rims?: { from: Point; color: Color; wide?: number; gap?: number; strength?: number }[] }

/** For the pictures of a drawing: a dark room with a pink lamp on one side and a blue one on the other, for a model as large as that. */
export const night = (big: number) => ({
  ground: "#1b1624", bare: true,
  show: { key: [0.42, 0.55, 0.72], edge: -0.12, soft: 0.05, shade: ["#c295ac", "#a694c0"], rims: [
    { from: [0.92, 0.25, 0], color: "#7fa2ff", wide: big * 0.0021, gap: big * 0.017 },
    { from: [-0.9, 0.42, 0], color: "#ff3fa8", strength: 1.5, wide: big * 0.0029, gap: big * 0.015 }] } satisfies Show,
});

export type Wireframe = "triangles" | "faces" | "hard";
interface Review { wireframe?: Wireframe; triangles?: boolean }

/** What a model is made of when looking at edges. The kernel knows its colour. */
const CLAY: Material = { name: "", base: [1, 1, 1], rough: 1, metal: 0, glow: [0, 0, 0], glass: 0, double: false };

/** The model drawn from each direction, side by side. With a `frame`, that box fills the pictures instead of the whole model. With
 * `cameras`, each picture is what one of them sees. `bare` leaves out the floor, `floor` has it at that height instead of under the
 * lowest point, and `sides` what a game doesn't draw: the back of faces
 * whose material has one side. `wireframe` draws dark edges on grey clay. `triangles: true` still draws every triangle. */
export function picture(parts: Part[], options: Review & { size?: number; from?: Point[]; ground?: string; fitted?: boolean; frame?: { low: Point; high: Point }; cameras?: Camera[]; bare?: boolean; floor?: number; sides?: boolean; show?: Show; whole?: boolean } = {}): { width: number; height: number; rgb: Uint8Array } {
  const size = options.size ?? 480;
  const { cameras } = options;
  const from = cameras ? cameras.map(({ at, to }) => [0, 1, 2].map((k) => at[k]! - to[k]!) as unknown as Point) : options.from ?? FOUR;
  const wire = options.wireframe ?? (options.triangles ? "triangles" : undefined);
  const lines = [undefined, "triangles", "faces", "hard"].indexOf(wire);
  if (lines < 0) throw new Error('For wireframe, write "triangles", "faces" or "hard".');
  if (lines) options = { ...options, show: undefined };
  if (options.show && !options.whole) return lampLit(parts, options, from, size);
  const whole = join(...everything(parts));
  // Only the textures this model shows, however many others were made.
  const layer = whole.mesh.layers.find((l) => l.id === MATERIAL);
  const shown = [...new Set(layer?.data ?? [0])].sort((a, b) => a - b);
  const slots = new Map(shown.map((k, i) => [k, i]));
  const mesh = layer && shown.some((k, i) => k !== i)
    ? { ...whole.mesh, layers: whole.mesh.layers.map((l) => l === layer ? { ...l, data: l.data.map((k) => slots.get(k)!) } : l) }
    : whole.mesh;
  const textures = new Map<Texture, number>();
  const cuts = new Set<Texture>();
  const at = (t: Texture | undefined) => {
    if (!t) return 0;
    if (!textures.has(t)) textures.set(t, textures.size + 1);
    return textures.get(t)!;
  };
  const looks = shown.map((k) => {
    const m: Material = lines ? { ...CLAY, double: materials[k]!.double, line: materials[k]!.line } : materials[k]!;
    // Only a picture with clear pixels cuts anything out.
    const cut = m.cut && m.image && clear(m.image);
    if (cut) cuts.add(m.image!);
    // A pane whose clear places are in its picture is drawn evenly clear.
    const glass = m.pane && m.image ? 1 - (1 - m.glass) * (1 - clearness(m.image)) : m.glass;
    return { m, cut, glass, image: at(m.image), shine: at(m.shine), finish: at(m.finish), bumps: at(m.bumps) };
  });
  const { low, high } = options.frame ?? {};
  const corners = low && high ? [0, 1, 2, 3, 4, 5, 6, 7].flatMap((k) => [k & 1 ? high[0] : low[0], k & 2 ? high[1] : low[1], k & 4 ? high[2] : low[2]]) : [];
  // A texture far finer than the picture is halved until it is at most this wide, which nobody can see.
  const most = options.frame || cameras ? 4096 : Math.floor(size * 1.25);
  const facts = [size, from.length, cameras ? 3 : options.frame ? 2 : options.fitted === false ? 0 : 1, (options.bare ? 1 : options.floor === undefined ? 0 : 2) + (options.show ? 4 : 0) + lines * 8, looks.length, ...looks.map(({ m, cut }) => (m.double || (!options.sides && !m.line && !cut) ? 1 : 0) + (cut ? 2 : 0) + (m.finish && m.shaded ? 4 : 0) + (m.line ? 8 : 0) + (m.unlit ? 16 : 0)), textures.size, most];
  const drawn = [...textures.keys()].flatMap((t) => pixels(t, cuts.has(t), most));
  const ints = new Int32Array(drawn.reduce((n, d) => n + d.length, facts.length));
  ints.set(facts);
  drawn.reduce((at, d) => (ints.set(d, at), at + d.length), facts.length);
  const { bytes } = call(
    op.draw,
    [...looks.flatMap(({ m, glass, image, shine, finish, bumps }) => [m.unlit ? 1 : m.rough, m.unlit ? 0 : m.metal, ...(m.unlit ? [1, 1, 1] : m.glow), ...m.base, glass, image, shine, finish, bumps]), ...linear(options.ground ?? "#e4e6ea").slice(0, 3), ...from.flat(), ...corners, ...(cameras ?? []).flatMap(({ at, to, wide }) => [...at, ...to, wide]), ...(options.bare || options.floor === undefined ? [] : [options.floor]), ...(options.show ? showing(options.show, from[0]!) : [])],
    ints,
    [mesh],
  );
  const width = size * from.length;
  const rgb = new Uint8Array(width * size * 3);
  for (let v = 0; v < from.length; v++)
    for (let y = 0; y < size; y++) rgb.set(bytes.subarray((v * size + y) * size * 3, (v * size + y + 1) * size * 3), (y * width + v * size) * 3);
  // A close-up reaches the edges, so a line keeps the pictures apart.
  if (low) for (let v = 1; v < from.length; v++) for (let y = 0; y < size; y++) rgb.fill(255, (y * width + v * size - 2) * 3, (y * width + v * size + 2) * 3);
  return { width, height: size, rgb };
}

/** Its lamp goes along with the camera, so each picture is drawn by itself, and twice as fine: ink and rims need smooth edges. */
function lampLit(parts: Part[], options: Parameters<typeof picture>[1], from: Point[], size: number): { width: number; height: number; rgb: Uint8Array } {
  const width = size * from.length;
  const rgb = new Uint8Array(width * size * 3);
  from.forEach((way, v) => {
    const { cameras } = options!;
    const fine = picture(parts, { ...options, size: size * 2, ...(cameras ? { cameras: [cameras[v]!] } : { from: [way] }), whole: true }).rgb;
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++)
        for (let c = 0; c < 3; c++) {
          const [up, down] = [((y * 2) * size * 2 + x * 2) * 3 + c, ((y * 2 + 1) * size * 2 + x * 2) * 3 + c];
          rgb[(y * width + v * size + x) * 3 + c] = (fine[up]! + fine[up + 3]! + fine[down]! + fine[down + 3]! + 2) >> 2;
        }
  });
  return { width, height: size, rgb };
}

function showing({ key, edge = 0.1, soft = 0.04, shade = ["#a878a8", "#8888c0"], rims = [] }: Show, from: Point): number[] {
  const of = (c: Color, much = 1) => linear(c).slice(0, 3).map((x) => x * much);
  // Right and up as the kernel has them, also from straight above.
  const z = unit(from);
  const flat = Math.sqrt(z[0] * z[0] + z[2] * z[2]);
  const x: Point = flat ? [z[2] / flat, 0, -z[0] / flat] : [z[1] > 0 ? 1 : -1, 0, 0];
  const y = cross(z, x);
  const lamp = [0, 1, 2].map((a) => x[a]! * key[0] + y[a]! * key[1] + z[a]! * key[2]);
  return [...lamp, edge, soft, ...of(shade[0]), ...of(shade[1]), rims.length, ...rims.flatMap(({ from: side, color, wide = 0.005, gap = 0.012, strength = 1 }) => [...side, ...of(color, strength), wide, gap])];
}

/** Moments of a movement side by side, all from one side, the front three-quarter view if none is said, at one scale and over one floor: the
 * lowest any of them reaches, or the height the model stands on. `close` gives each moment a frame of its own instead. */
export function moments(each: Part[][], floor?: number, size = 480, light: Partial<ReturnType<typeof night>> & Review = {}, from: Point = FOUR[0]!, close?: { low: Point; high: Point }[]): { width: number; height: number; rgb: Uint8Array } {
  const all = each.map((parts) => join(...everything(parts)).bounds);
  const far = (end: "low" | "high", pick: (...x: number[]) => number) => [0, 1, 2].map((a) => pick(...all.map((b) => b[end][a]!))) as unknown as Point;
  const frame = { low: far("low", Math.min), high: far("high", Math.max) };
  const under = floor ?? frame.low[1];
  if (under < frame.low[1]) frame.low = [frame.low[0], under, frame.low[2]];
  const width = size * each.length;
  const rgb = new Uint8Array(width * size * 3);
  each.forEach((parts, k) => {
    const one = picture(parts, { size, from: [from], frame: close?.[k] ?? frame, floor: under, ...light });
    for (let y = 0; y < size; y++) rgb.set(one.rgb.subarray(y * size * 3, (y + 1) * size * 3), (y * width + k * size) * 3);
  });
  return { width, height: size, rgb };
}

/** The pieces of a kit, each as large as its picture allows, four in a row or six when there are many: all from the front three-quarter view, and then all from
 * the back one. */
export function pieces(parts: Part[], light: Partial<ReturnType<typeof night>> = {}): { width: number; height: number; rgb: Uint8Array } {
  const [size, most] = parts.length > 8 ? [320, 6] : [480, 4];
  const across = Math.min(most, parts.length);
  const down = Math.ceil(parts.length / across);
  const width = size * across;
  const rgb = new Uint8Array(width * size * down * 2 * 3).fill(255);
  parts.forEach((part, k) => {
    const both = picture([part], { size, from: [FOUR[0]!, FOUR[2]!], ...light });
    for (const [side, first] of [0, down].entries())
      for (let y = 0; y < size; y++) rgb.set(both.rgb.subarray((y * 2 + side) * size * 3, (y * 2 + side + 1) * size * 3), (((first + Math.floor(k / across)) * size + y) * width + (k % across) * size) * 3);
  });
  return { width, height: size * down * 2, rgb };
}

/** What of the parts is in this box: the faces that reach into it, so that nothing stands before them. */
export function within(parts: Part[], low: Point, high: Point): Part[] {
  return everything(parts).flatMap((shape, i): Part[] => {
    const { co, starts, corners, layers } = shape.mesh;
    const kept: number[] = [];
    for (let f = 0; f + 1 < starts.length; f++) {
      let inside = false;
      for (let c = starts[f]!; c < starts[f + 1]! && !inside; c++) inside = [0, 1, 2].every((a) => co[corners[c]! * 3 + a]! >= low[a]! && co[corners[c]! * 3 + a]! <= high[a]!);
      if (inside) kept.push(f);
    }
    if (!kept.length) return [];
    const ends = [0];
    for (const f of kept) ends.push(ends[ends.length - 1]! + starts[f + 1]! - starts[f]!);
    const turns = kept.flatMap((f) => Array.from({ length: starts[f + 1]! - starts[f]! }, (_, k) => starts[f]! + k));
    const taken = (on: number, width: number, data: ArrayLike<number>) => Float64Array.from((on === 1 ? kept : turns).flatMap((k) => Array.from({ length: width }, (_, w) => data[k * width + w]!)));
    return [{ name: `${i}`, parts: [], shape: new Shape({ co, starts: Int32Array.from(ends), corners: Int32Array.from(turns, (c) => corners[c]!), layers: layers.map((l) => (l.on === 0 ? l : { ...l, data: taken(l.on, l.width, l.data) })) }) }];
  });
}

/** For pictures as a console of 1998 made them: nothing but fog behind the model. */
export const foggy = (fog: Color) => ({ ground: fog, bare: true });

/** The order in which the pixels of a square of four by four go one step up, as those consoles mixed colours they didn't have. */
const DITHER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const five = (x: number, k: number) => (Math.min(31, Math.floor((Math.min(Math.max(x, 0), 255) * 31) / 255 + (DITHER[k]! + 0.5) / 16)) * 255) / 31;
/** A drawing as such a console shows it: one pixel for each `step` of them, dim, `haze` of it lost in the fog, and 32 steps of each colour. */
export function coarse({ width, height, rgb }: { width: number; height: number; rgb: Uint8Array }, fog: Color, step = 3, haze = 0): { width: number; height: number; rgb: Uint8Array } {
  const back = linear(fog).slice(0, 3).map((x) => Math.round(255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * pow(x, 1 / 2.4) - 0.055)));
  const out = new Uint8Array(rgb.length);
  if (!Number.isSafeInteger(step) || step < 1) throw new RangeError("A pixel must be at least one whole dot across.");
  // Light and dither one sample per block, then repeat its first row.
  for (let y = 0; y < height; y += step) {
    const row = Math.min(y + (step >> 1), height - 1) * width;
    for (let x = 0; x < width; x += step) {
      const from = (row + Math.min(x + (step >> 1), width - 1)) * 3;
      const r = rgb[from]!, g = rgb[from + 1]!, b = rgb[from + 2]!;
      const same = Math.abs(r - back[0]!) <= 2 && Math.abs(g - back[1]!) <= 2 && Math.abs(b - back[2]!) <= 2;
      const dim = same || Math.max(r, g, b) > 235 ? 1 : 0.72;
      const tile = ((y / step) % 4) * 4 + (x / step) % 4;
      const at = (y * width + x) * 3;
      for (let c = 0; c < 3; c++) {
        const v = rgb[from + c]! * dim;
        out[at + c] = five(v + (back[c]! - v) * haze, tile);
      }
      for (let k = 1; k < step && x + k < width; k++) {
        for (let c = 0; c < 3; c++) out[at + k * 3 + c] = out[at + c]!;
      }
    }
    for (let k = 1; k < step && y + k < height; k++) out.copyWithin((y + k) * width * 3, y * width * 3, (y + 1) * width * 3);
  }
  return { width, height, rgb: out };
}

/** The model in the fog as someone 1.6 m tall sees it from near, from the middle and from far, each picture 240 lines high. The fog takes `thick` metres to hide almost all. */
export function inFog(parts: Part[], fog: Color, thick: number): { width: number; height: number; rgb: Uint8Array; far: number[] } {
  const { low, high } = join(...everything(parts)).bounds;
  const [tall, wide] = [high[1] - low[1], Math.hypot(high[0] - low[0], high[2] - low[2])];
  const far = [0.12, 0.28, 0.5].map((share) => Math.max(share * thick, Math.max(tall, wide) * (0.6 + share)));
  const [x, z] = [(low[0] + high[0]) / 2, (low[2] + high[2]) / 2];
  const size = 480;
  const drawn = far.map((d) => {
    const to: Point = [x, low[1] + tall * 0.5, z];
    const one = picture(parts, { size, ground: fog as string, bare: true, cameras: [{ at: [x + d * 0.45, Math.max(low[1] + 1.6, to[1]), z + d * 0.893], to, wide: 1 }] });
    return coarse(one, fog, 2, 1 - pow(Math.E, -3 * pow(d / thick, 1.5)));
  });
  const width = size * far.length;
  const rgb = new Uint8Array(width * size * 3);
  drawn.forEach((one, k) => { for (let y = 0; y < size; y++) rgb.set(one.rgb.subarray(y * size * 3, (y + 1) * size * 3), (y * width + k * size) * 3); });
  return { width, height: size, rgb, far };
}
