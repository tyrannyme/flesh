import { type Mesh } from "./kernel.ts";
import { Moving } from "./motion.ts";
import { aged, join, Shape, type Here, type Ink, type Point } from "./shape.ts";

/** Parts by name, as a script exports them. */
export type Parts = { [name: string]: Shape | Parts };

/** Paints a whole model in one picture, whatever its parts: `paint(model, (p, here) => …, 1024)`. As `shape.paint`, where `here`
 * also feels the parts beside it. */
export function paint<T extends Shape | Parts>(model: T, f: (p: Point, here: Here) => Ink, size: number | { size: number; reach?: number; hard?: boolean } = 1024): T {
  return whole(model, (all) => all.paint(f, size));
}

/** Does something to the surface of all shapes of a model at once, and takes them apart again. */
function whole<T extends Shape | Parts>(model: T, change: (all: Shape) => Shape): T {
  const all: Shape[] = [];
  const walk = (x: Shape | Parts, name: string): void => {
    if (x instanceof Shape) return void all.push(x);
    if (x instanceof Moving) throw new Error("A moving model can't be painted or worn any more. Do that first: moving(worn({ body, arm }), { clips }).");
    if (!x || typeof x !== "object") throw new Error(`paint: ${name || "the model"} is not a shape.`);
    for (const [k, v] of Object.entries(x)) walk(v, name ? `${name}.${k}` : k);
  };
  walk(model, "");
  if (all.length === 0) throw new Error("paint: there is no shape in this model.");
  const { mesh } = change(join(...all));
  let face = 0;
  const parts = all.map((s) => new Shape(faces(mesh, face, (face += s.mesh.starts.length - 1)), s.origin));
  let next = 0;
  const put = (x: Shape | Parts): Shape | Parts =>
    x instanceof Shape ? parts[next++]! : Object.fromEntries(Object.entries(x).map(([k, v]) => [k, put(v)]));
  return put(model) as T;
}

/** The faces from `from` up to `to` as a mesh of their own. */
function faces(m: Mesh, from: number, to: number): Mesh {
  const [first, last] = [m.starts[from]!, m.starts[to]!];
  const now = new Map<number, number>();
  const corners = m.corners.slice(first, last).map((v) => {
    if (!now.has(v)) now.set(v, now.size);
    return now.get(v)!;
  });
  const kept = [...now.keys()];
  const co = new Float64Array(kept.length * 3);
  kept.forEach((v, i) => co.set(m.co.subarray(v * 3, v * 3 + 3), i * 3));
  return {
    co,
    starts: m.starts.slice(from, to + 1).map((c) => c - first),
    corners,
    layers: m.layers.map((l) => {
      if (l.on === 1) return { ...l, data: l.data.slice(from * l.width, to * l.width) };
      if (l.on === 2) return { ...l, data: l.data.slice(first * l.width, last * l.width) };
      const data = new Float64Array(kept.length * l.width);
      kept.forEach((v, i) => data.set(l.data.subarray(v * l.width, (v + 1) * l.width), i * l.width));
      return { ...l, data };
    }),
  };
}

/** Gives a finished model the marks of use, in one picture for all of it: grime in corners and where parts meet, edges rubbed
 * bare, dirt near the ground, and on metal, tarnish in blotches with a shine that comes and goes. Glass and what glows stay
 * clean. `amount` goes from 0, as new, to 1, dug up. A material keeps its name and can still be recoloured. */
export function worn<T extends Shape | Parts>(model: T, amount = 0.5, { size = 1024, seed = 0 }: { size?: number; seed?: number } = {}): T {
  if (!(amount >= 0 && amount <= 1)) throw new Error(`worn: ${amount} is not between 0, as new, and 1, dug up.`);
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  const measure = (x: Shape | Parts): void => {
    if (!(x instanceof Shape)) return Object.values(x).forEach(measure);
    for (let a = 0; a < 3; a++) {
      low[a] = Math.min(low[a]!, x.bounds.low[a]!);
      high[a] = Math.max(high[a]!, x.bounds.high[a]!);
    }
  };
  if (!(model instanceof Moving)) measure(model);
  const big = Math.hypot(...low.map((l, a) => high[a]! - l));
  const tall = high[1]! - low[1]!;
  return whole(model, (all) => aged(all, { amount, size, seed, big, low: low[1]!, tall }));
}
