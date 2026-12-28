import { call, MATERIAL, op } from "./kernel.ts";
import { join, lined, linear, materials, Shape, type Point, type Texture } from "./shape.ts";
import type { Part } from "./glb.ts";
import { pixelsOf } from "./png.ts";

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

/** The model drawn from each direction, side by side. With a `frame`, that box fills the pictures instead of the whole model. With
 * `cameras`, each picture is what one of them sees. `bare` leaves out the floor, `floor` has it at that height instead of under the
 * lowest point, and `sides` what a game doesn't draw: the back of faces
 * whose material has one side. */
export function picture(parts: Part[], options: { size?: number; from?: Point[]; ground?: string; fitted?: boolean; frame?: { low: Point; high: Point }; cameras?: Camera[]; bare?: boolean; floor?: number; sides?: boolean } = {}): { width: number; height: number; rgb: Uint8Array } {
  const size = options.size ?? 480;
  const { cameras } = options;
  const from = cameras ? cameras.map(({ at, to }) => [0, 1, 2].map((k) => at[k]! - to[k]!) as unknown as Point) : options.from ?? FOUR;
  const whole = join(...everything(parts));
  // Only the textures this model shows, however many others were made.
  const shown = new Set(whole.mesh.layers.find((l) => l.id === MATERIAL)?.data ?? [0]);
  const textures: Texture[] = [];
  const cuts = new Set<Texture>();
  const looks = materials.map((m, k) => {
    const at = (t: Texture | undefined) => (!t || !shown.has(k) ? 0 : (textures.includes(t) || textures.push(t), textures.indexOf(t) + 1));
    // Only a picture with clear pixels cuts anything out.
    const cut = m.cut && m.image && shown.has(k) && clear(m.image);
    if (cut) cuts.add(m.image!);
    // A pane whose clear places are in its picture is drawn evenly clear.
    const glass = m.pane && m.image && shown.has(k) ? 1 - (1 - m.glass) * (1 - clearness(m.image)) : m.glass;
    return { m, cut, glass, image: at(m.image), shine: at(m.shine), finish: at(m.finish), bumps: at(m.bumps) };
  });
  const { low, high } = options.frame ?? {};
  const corners = low && high ? [0, 1, 2, 3, 4, 5, 6, 7].flatMap((k) => [k & 1 ? high[0] : low[0], k & 2 ? high[1] : low[1], k & 4 ? high[2] : low[2]]) : [];
  // A texture far finer than the picture is halved until it is at most this wide, which nobody can see.
  const most = options.frame || cameras ? 4096 : Math.floor(size * 1.25);
  const facts = [size, from.length, cameras ? 3 : options.frame ? 2 : options.fitted === false ? 0 : 1, options.bare ? 1 : options.floor === undefined ? 0 : 2, looks.length, ...looks.map(({ m, cut }) => (m.double || (!options.sides && !m.line) ? 1 : 0) + (cut ? 2 : 0) + (m.finish && m.shaded ? 4 : 0) + (m.line ? 8 : 0) + (m.unlit ? 16 : 0)), textures.length, most];
  const drawn = textures.flatMap((t) => pixels(t, cuts.has(t), most));
  const ints = new Int32Array(drawn.reduce((n, d) => n + d.length, facts.length));
  ints.set(facts);
  drawn.reduce((at, d) => (ints.set(d, at), at + d.length), facts.length);
  const { bytes } = call(
    op.draw,
    [...looks.flatMap(({ m, glass, image, shine, finish, bumps }) => [m.unlit ? 1 : m.rough, m.unlit ? 0 : m.metal, ...(m.unlit ? [1, 1, 1] : m.glow), ...m.base, glass, image, shine, finish, bumps]), ...linear(options.ground ?? "#e4e6ea").slice(0, 3), ...from.flat(), ...corners, ...(cameras ?? []).flatMap(({ at, to, wide }) => [...at, ...to, wide]), ...(options.bare || options.floor === undefined ? [] : [options.floor])],
    ints,
    [whole.mesh],
  );
  const width = size * from.length;
  const rgb = new Uint8Array(width * size * 3);
  for (let v = 0; v < from.length; v++)
    for (let y = 0; y < size; y++) rgb.set(bytes.subarray((v * size + y) * size * 3, (v * size + y + 1) * size * 3), (y * width + v * size) * 3);
  // A close-up reaches the edges, so a line keeps the pictures apart.
  if (low) for (let v = 1; v < from.length; v++) for (let y = 0; y < size; y++) rgb.fill(255, (y * width + v * size - 2) * 3, (y * width + v * size + 2) * 3);
  return { width, height: size, rgb };
}

/** Moments of a movement side by side, all from the front three-quarter view, at one scale and over one floor: the lowest any of them
 * reaches, or the height the model stands on. */
export function moments(each: Part[][], floor?: number, size = 480): { width: number; height: number; rgb: Uint8Array } {
  const all = each.map((parts) => join(...everything(parts)).bounds);
  const far = (end: "low" | "high", pick: (...x: number[]) => number) => [0, 1, 2].map((a) => pick(...all.map((b) => b[end][a]!))) as unknown as Point;
  const frame = { low: far("low", Math.min), high: far("high", Math.max) };
  const under = floor ?? frame.low[1];
  if (under < frame.low[1]) frame.low = [frame.low[0], under, frame.low[2]];
  const width = size * each.length;
  const rgb = new Uint8Array(width * size * 3);
  each.forEach((parts, k) => {
    const one = picture(parts, { size, from: [FOUR[0]!], frame, floor: under });
    for (let y = 0; y < size; y++) rgb.set(one.rgb.subarray(y * size * 3, (y + 1) * size * 3), (y * width + k * size) * 3);
  });
  return { width, height: size, rgb };
}

/** The pieces of a kit, each as large as its picture allows, four in a row or six when there are many: all from the front three-quarter view, and then all from
 * the back one. */
export function pieces(parts: Part[]): { width: number; height: number; rgb: Uint8Array } {
  const [size, most] = parts.length > 8 ? [320, 6] : [480, 4];
  const across = Math.min(most, parts.length);
  const down = Math.ceil(parts.length / across);
  const width = size * across;
  const rgb = new Uint8Array(width * size * down * 2 * 3).fill(255);
  parts.forEach((part, k) => {
    const both = picture([part], { size, from: [FOUR[0]!, FOUR[2]!] });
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
