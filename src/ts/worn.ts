import { type Mesh } from "./kernel.ts";
import { Moving } from "./motion.ts";
import { join, noise, Shape, type Here, type Ink, type Mixed, type Point } from "./shape.ts";

/** Parts by name, as a script exports them. */
export type Parts = { [name: string]: Shape | Parts };

/** Paints a whole model in one picture, whatever its parts: `paint(model, (p, here) => …, 1024)`. As `shape.paint`, where `here`
 * also feels the parts beside it. */
export function paint<T extends Shape | Parts>(model: T, f: (p: Point, here: Here) => Ink, size: number | { size: number; reach?: number; hard?: boolean } = 1024): T {
  const all: Shape[] = [];
  const walk = (x: Shape | Parts, name: string): void => {
    if (x instanceof Shape) return void all.push(x);
    if (x instanceof Moving) throw new Error("A moving model can't be painted or worn any more. Do that first: moving(worn({ body, arm }), { clips }).");
    if (!x || typeof x !== "object") throw new Error(`paint: ${name || "the model"} is not a shape.`);
    for (const [k, v] of Object.entries(x)) walk(v, name ? `${name}.${k}` : k);
  };
  walk(model, "");
  if (all.length === 0) throw new Error("paint: there is no shape in this model.");
  const { mesh } = join(...all).paint(f, size);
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
  const step = (x: number, from: number, to: number) => {
    const t = Math.min(Math.max((x - from) / (to - from), 0), 1);
    return t * t * (3 - 2 * t);
  };
  const darker = (c: Mixed, by: Mixed, t: number): Mixed => [c[0] * (1 + (by[0] - 1) * t), c[1] * (1 + (by[1] - 1) * t), c[2] * (1 + (by[2] - 1) * t)];
  // Shade on anything but metal: the same colour, deeper, as light does in a fold. Brown over skin or cream only looks dirty.
  const deeper = (c: Mixed, t: number): Mixed => {
    const top = Math.max(c[0], c[1], c[2], 1e-6);
    return darker(c, c.map((x) => 0.12 + 0.36 * (x / top)) as unknown as Mixed, t);
  };
  // From no wear to plain wear at a half, and on to neglect.
  const strong = Math.min(amount * 1.6, 1);
  return paint(model, (p, here) => {
    const m = here.material;
    if (m.glass > 0 || m.glow.some((x) => x > 0)) return;
    const wide = noise(p, big * 0.1, seed);
    const fine = noise(p, big * 0.027, seed + 1);
    const grime = Math.min(step(here.hollow, 0, 0.4) * (0.6 + 0.8 * fine) + 0.7 * step(0.45 - here.open, 0, 0.4) * wide + 0.5 * step(tall * 0.16 - (p[1] - low[1]!), 0, tall * 0.16) * wide, 1) * strong;
    const rubbed = step(here.edge * (0.6 + 0.8 * fine), 0.25, 0.85) * strong;
    let { color, rough, metal } = here;
    // Dents and pits: how light plays on something handled, more than what anyone sees of them.
    let bump = 0;
    if (metal > 0.5) {
      // Broad and faint: what sells metal is a long clean reflection, broken only where hands and weather got to it.
      const tarnish = step(noise(p, big * 0.2, seed + 2), 0.62 - 0.35 * amount, 1 - 0.35 * amount) * (1 - rubbed) * strong;
      color = darker(color, [0.33, 0.28, 0.21], tarnish * 0.65);
      rough += tarnish * 0.13;
      rough *= 1 - 0.3 * rubbed;
      bump = big * strong * 0.0008 * noise(p, big * 0.16, seed + 3);
    } else {
      color = deeper(color, step(wide, 0.35, 0.9) * 0.22 * strong);
      // Lighter, and still its own colour.
      const lift = 1 + 0.55 * rubbed;
      color = [color[0] * lift + 0.012 * rubbed, color[1] * lift + 0.01 * rubbed, color[2] * lift + 0.008 * rubbed];
      rough += (fine - 0.5) * 0.12 * strong;
    }
    // Soft shade first, then dirt.
    // Metal has no soft light of its own to lose, so its shade is painted. On the rest the `shaded` picture does most of it.
    const shade = step(1 - here.open, 0.15, 0.9) * (metal > 0.5 ? 0.6 : 0.3) * strong;
    if (metal > 0.5) color = darker(darker(color, [0.4, 0.34, 0.3], shade), [0.13, 0.105, 0.08], grime * 0.85);
    else color = darker(deeper(deeper(color, shade), Math.min(grime * 1.1, 1)), [0.3, 0.25, 0.2], grime * grime * 0.45);
    rough += (0.8 - rough) * grime * 0.85;
    return { color, rough: Math.min(Math.max(rough, 0.05), 1), metal: metal * (1 - 0.5 * grime), bump };
  }, { size, reach: big * 0.012 });
}
