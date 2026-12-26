import { call, MATERIAL, op } from "./kernel.ts";
import { join, linear, materials, type Point, type Shape, type Texture } from "./shape.ts";
import type { Part } from "./glb.ts";
import { unpng } from "./png.ts";

const everything = (parts: Part[]): Shape[] => parts.flatMap((p) => [...(p.shape ? [p.shape] : []), ...everything(p.parts)]);

/** The front three-quarter view, the side, the back three-quarter view and one from above. */
export const FOUR: Point[] = [[0.62, 0.38, 1], [1, 0.12, 0.001], [-0.62, 0.38, -1], [-0.35, 1.5, 0.75]];

const opened = new WeakMap<Texture, Map<number, Int32Array>>();
/** A texture the way the kernel takes it: its size, whether it has hard pixels or holds amounts, and the pixels. One far finer
 * than the picture is halved until it is at most `most` wide, which nobody can see. */
function pixels(t: Texture, amounts: boolean, most: number): Int32Array {
  const kept = opened.get(t) ?? new Map<number, Int32Array>();
  opened.set(t, kept);
  let found = kept.get(most);
  if (found) return found;
  let { width, height, rgba } = unpng(t.png);
  while (!t.hard && Math.max(width, height) > most && width % 2 === 0 && height % 2 === 0) {
    const half = new Uint8Array((rgba.length / 4) | 0);
    for (let y = 0, to = 0; y < height; y += 2)
      for (let x = 0; x < width; x += 2, to += 4) {
        const k = (y * width + x) * 4;
        const down = k + width * 4;
        for (let q = 0; q < 4; q++) half[to + q] = (rgba[k + q]! + rgba[k + 4 + q]! + rgba[down + q]! + rgba[down + 4 + q]! + 2) >> 2;
      }
    [rgba, width, height] = [half, width / 2, height / 2];
  }
  found = new Int32Array(3 + rgba.length / 4);
  found.set([width, height, (t.hard ? 1 : 0) + (amounts ? 2 : 0)]);
  for (let k = 0, to = 3; k < rgba.length; k += 4) found[to++] = (rgba[k]! << 16) | (rgba[k + 1]! << 8) | rgba[k + 2]!;
  kept.set(most, found);
  return found;
}

/** The model drawn from each direction, side by side. With a `frame`, that box fills the pictures instead of the whole model. */
export function picture(parts: Part[], options: { size?: number; from?: Point[]; ground?: string; fitted?: boolean; frame?: { low: Point; high: Point } } = {}): { width: number; height: number; rgb: Uint8Array } {
  const size = options.size ?? 480;
  const from = options.from ?? FOUR;
  const whole = join(...everything(parts));
  // Only the textures this model shows, however many others were made.
  const shown = new Set(whole.mesh.layers.find((l) => l.id === MATERIAL)?.data ?? [0]);
  const textures: Texture[] = [];
  const amounts = new Set<Texture>();
  const looks = materials.map((m, k) => {
    const at = (t: Texture | undefined) => (!t || !shown.has(k) ? 0 : (textures.includes(t) || textures.push(t), textures.indexOf(t) + 1));
    if (m.finish) amounts.add(m.finish);
    if (m.bumps) amounts.add(m.bumps);
    return { m, image: at(m.image), shine: at(m.shine), finish: at(m.finish), bumps: at(m.bumps) };
  });
  const { low, high } = options.frame ?? {};
  const corners = low && high ? [0, 1, 2, 3, 4, 5, 6, 7].flatMap((k) => [k & 1 ? high[0] : low[0], k & 2 ? high[1] : low[1], k & 4 ? high[2] : low[2]]) : [];
  const facts = [size, from.length, options.frame ? 2 : options.fitted === false ? 0 : 1, looks.length, textures.length];
  const drawn = textures.map((t) => pixels(t, amounts.has(t), options.frame ? 4096 : size * 1.25));
  const ints = new Int32Array(drawn.reduce((n, d) => n + d.length, facts.length));
  ints.set(facts);
  drawn.reduce((at, d) => (ints.set(d, at), at + d.length), facts.length);
  const { bytes } = call(
    op.draw,
    [...looks.flatMap(({ m, image, shine, finish, bumps }) => [m.rough, m.metal, ...m.glow, ...m.base, m.glass, image, shine, finish, bumps]), ...linear(options.ground ?? "#e4e6ea").slice(0, 3), ...from.flat(), ...corners],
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

/** Moments of a movement side by side, all from the front three-quarter view and at one scale. */
export function moments(each: Part[][], size = 480): { width: number; height: number; rgb: Uint8Array } {
  const all = each.map((parts) => join(...everything(parts)).bounds);
  const far = (end: "low" | "high", pick: (...x: number[]) => number) => [0, 1, 2].map((a) => pick(...all.map((b) => b[end][a]!))) as unknown as Point;
  const frame = { low: far("low", Math.min), high: far("high", Math.max) };
  const width = size * each.length;
  const rgb = new Uint8Array(width * size * 3);
  each.forEach((parts, k) => {
    const one = picture(parts, { size, from: [FOUR[0]!], frame });
    for (let y = 0; y < size; y++) rgb.set(one.rgb.subarray(y * size * 3, (y + 1) * size * 3), (y * width + k * size) * 3);
  });
  return { width, height: size, rgb };
}
