import { flat } from "./check.ts";
import type { Parts } from "./finish.ts";
import { call, sheetPixel, withBytes } from "./kernel.ts";
import { unpng } from "./png.ts";
import { join, type Flat, type Here, type Point, type Shape } from "./shape.ts";
import { partsOf } from "./script.ts";

const MODEL_SHEET = 85, SHEET_SPANS = 86, SHEET_FIT = 87;

interface SheetOptions {
  /** Columns where the side and back start, counting from zero. Otherwise the two widest gaps. */
  cuts?: Flat;
  /** Which side the artist stood on. From the right (+X), the subject faces left. */
  side?: "left" | "right";
  /** On plain ground, the most each channel can differ from the top left pixel and still count as ground. */
  tolerance?: number;
}

/** A PNG of a front, side and back, from left to right. Each outline stands at zero and measures tall metres. */
export function sheet(png: Uint8Array, tall: number, { cuts, side = "right", tolerance = 8 }: SheetOptions = {}) {
  if (!Number.isFinite(tall) || tall <= 0) throw new Error("sheet: give the height in metres, for example sheet(png, 1.8).");
  if (side !== "left" && side !== "right") throw new Error('sheet: choose side "left" or "right".');
  if (!Number.isInteger(tolerance) || tolerance < 0 || tolerance > 255) throw new Error("sheet: use a whole number from 0 to 255 for tolerance.");
  const { width, height, rgba } = unpng(png);
  const [a, b] = cuts ?? [0, 0];
  if (cuts && !(Number.isInteger(a) && Number.isInteger(b) && a > 0 && a < b && b < width)) {
    throw new Error(`sheet: give two columns in increasing order inside the ${width} pixels across.`);
  }
  const data = call(MODEL_SHEET, [], withBytes([width, height, a, b, side === "right" ? 1 : 0, tolerance], rgba)).i;
  const [fw, fh, sw, sh, bw, bh] = data;
  if (!fw || !fh || !sw || !sh || !bw || !bh) {
    const missing = !fw ? "front" : !sw ? "side" : "back";
    throw new Error(`sheet: can't find the ${missing} view. Leave clear gaps between front, side and back or give the two cuts in pixels.`);
  }
  const colors = data.subarray(6);
  const pixel = sheetPixel();
  const at = (x: number, y: number, z: number, nx: number, nz: number) => pixel(x, y, z, nx, nz, tall, fw, fh, sw, sh, bw, bh);
  const color = (index: number) => {
    const rgb = colors[index];
    return rgb === undefined || rgb < 0 ? undefined : "#" + rgb.toString(16).padStart(6, "0");
  };
  const view = (wide: number, high: number, nx: number, nz: number) => ({
    /** The separate intervals of the outline at y, in metres along X (side: Z). */
    spans(y: number): Flat[] {
      if (!Number.isFinite(y)) throw new Error("sheet.spans: give a height in metres.");
      const middle = at(0, y, 0, nx, nz);
      if (middle < 0) return [];
      const row = middle - Math.floor(wide / 2);
      const edges = call(SHEET_SPANS, [tall, high], colors.subarray(row, row + wide)).f;
      const spans: Flat[] = [];
      for (let i = 0; i < edges.length; i += 2) spans.push([edges[i]!, edges[i + 1]!]);
      return spans;
    },
    /** A hex colour, or undefined off the drawing. Across is X (side: Z). */
    color(across: number, y: number) {
      if (!Number.isFinite(across) || !Number.isFinite(y)) throw new Error("sheet.color: give two coordinates in metres.");
      return color(at(across, y, across, nx, nz));
    },
  });
  return {
    front: view(fw, fh, 0, 1),
    side: view(sw, sh, 1, 0),
    back: view(bw, bh, 0, -1),
    /** Use as a paint function. Ground leaves the previous colour alone. */
    project: ([x, y, z]: Point, { normal }: Pick<Here, "normal">) => color(at(x, y, z, normal[0], normal[2])),
    /** Area in both silhouettes divided by area in either, from 0 to 1 per view. */
    fit(model: Shape | Parts) {
      const { mesh } = join(...flat(partsOf(model, "sheet.fit")).map(({ shape }) => shape));
      const fit = call(SHEET_FIT, [tall], data, [{ ...mesh, layers: [] }]);
      return { front: fit.num(), side: fit.num(), back: fit.num() };
    },
  };
}
