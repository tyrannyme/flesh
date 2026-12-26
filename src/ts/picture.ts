import zlib from "node:zlib";
import { call, op } from "./kernel.ts";
import { join, linear, materials, type Point, type Shape } from "./shape.ts";
import type { Part } from "./glb.ts";

const everything = (parts: Part[]): Shape[] => parts.flatMap((p) => [...(p.shape ? [p.shape] : []), ...everything(p.parts)]);

/** The front three-quarter view, the side, the back three-quarter view and one from above. */
export const FOUR: Point[] = [[0.62, 0.38, 1], [1, 0.12, 0.001], [-0.62, 0.38, -1], [-0.35, 1.5, 0.75]];

/** The model drawn from each direction, side by side. */
export function picture(parts: Part[], options: { size?: number; from?: Point[]; ground?: string; fitted?: boolean } = {}): { width: number; height: number; rgb: Uint8Array } {
  const size = options.size ?? 480;
  const from = options.from ?? FOUR;
  const whole = join(...everything(parts));
  const { bytes } = call(
    op.draw,
    [...materials.flatMap((m) => [m.rough, m.metal, ...m.glow]), ...linear(options.ground ?? "#e4e6ea").slice(0, 3), ...from.flat()],
    [size, from.length, options.fitted === false ? 0 : 1, materials.length],
    [whole.mesh],
  );
  const width = size * from.length;
  const rgb = new Uint8Array(width * size * 3);
  for (let v = 0; v < from.length; v++)
    for (let y = 0; y < size; y++) rgb.set(bytes.subarray((v * size + y) * size * 3, (v * size + y + 1) * size * 3), (y * width + v * size) * 3);
  return { width, height: size, rgb };
}

export function png(p: { width: number; height: number; rgb: Uint8Array }): Uint8Array {
  const line = p.width * 3;
  const raw = new Uint8Array((line + 1) * p.height);
  for (let y = 0; y < p.height; y++) {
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
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head),
    chunk("IDAT", zlib.deflateSync(raw, { level: 3 })),
    chunk("IEND", new Uint8Array()),
  ]);
}
