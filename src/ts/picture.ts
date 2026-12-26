import { call, MATERIAL, op } from "./kernel.ts";
import { join, linear, materials, type Point, type Shape, type Texture } from "./shape.ts";
import type { Part } from "./glb.ts";
import { unpng } from "./png.ts";

const everything = (parts: Part[]): Shape[] => parts.flatMap((p) => [...(p.shape ? [p.shape] : []), ...everything(p.parts)]);

/** The front three-quarter view, the side, the back three-quarter view and one from above. */
export const FOUR: Point[] = [[0.62, 0.38, 1], [1, 0.12, 0.001], [-0.62, 0.38, -1], [-0.35, 1.5, 0.75]];

const opened = new WeakMap<Texture, number[]>();
/** A texture the way the kernel takes it: its size, whether it has hard pixels or holds amounts, and the pixels. */
function pixels(t: Texture, amounts: boolean): number[] {
  let found = opened.get(t);
  if (!found) {
    const { width, height, rgba } = unpng(t.png);
    found = [width, height, (t.hard ? 1 : 0) + (amounts ? 2 : 0)];
    for (let k = 0; k < rgba.length; k += 4) found.push((rgba[k]! << 16) | (rgba[k + 1]! << 8) | rgba[k + 2]!);
    opened.set(t, found);
  }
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
    return { m, image: at(m.image), shine: at(m.shine), finish: at(m.finish) };
  });
  const { low, high } = options.frame ?? {};
  const corners = low && high ? [0, 1, 2, 3, 4, 5, 6, 7].flatMap((k) => [k & 1 ? high[0] : low[0], k & 2 ? high[1] : low[1], k & 4 ? high[2] : low[2]]) : [];
  const { bytes } = call(
    op.draw,
    [...looks.flatMap(({ m, image, shine, finish }) => [m.rough, m.metal, ...m.glow, ...m.base, m.glass, image, shine, finish]), ...linear(options.ground ?? "#e4e6ea").slice(0, 3), ...from.flat(), ...corners],
    [size, from.length, options.frame ? 2 : options.fitted === false ? 0 : 1, looks.length, textures.length, ...textures.flatMap((t) => pixels(t, amounts.has(t)))],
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
