import { type Mesh } from "./kernel.ts";
import { Moving } from "./motion.ts";
import { Socket } from "./socket.ts";
import { MATERIAL } from "./kernel.ts";
import { aged, crowned, cutOut, join, materials, Shape, type Here, type Ink, type Point } from "./shape.ts";

/** Parts by name, as a script exports them. */
export type Parts = { [name: string]: Shape | Socket | Parts };

/** Paints a whole model in one picture, whatever its parts: `paint(model, (p, here) => …, 1024)`. As `shape.paint`, where `here`
 * also feels the parts beside it. */
export function paint<T extends Shape | Parts>(model: T, f: (p: Point, here: Here) => Ink, size: number | { size: number; reach?: number; hard?: boolean } = 1024): T {
  return whole(model, (all) => all.paint(f, size));
}

/** Does something to the surface of all shapes of a model at once, and takes them apart again. Cards keep the picture that all copies
 * share: they are only given to `change`, and to `shade`. */
function whole<T extends Shape | Parts>(model: T, change: (all: Shape, cards?: Shape) => Shape, shade?: (cards: Shape, rest?: Shape) => Shape): T {
  const all: Shape[] = [];
  const walk = (x: Shape | Socket | Parts, name: string): void => {
    if (x instanceof Socket) return;
    if (x instanceof Shape) return void all.push(x);
    if (x instanceof Moving) throw new Error("A moving model can't be painted or finished any more. Do that first: moving(finish({ body, arm }), { clips }).");
    if (!x || typeof x !== "object") throw new Error(`paint: ${name || "the model"} is not a shape.`);
    for (const [k, v] of Object.entries(x)) walk(v, name ? `${name}.${k}` : k);
  };
  walk(model, "");
  if (all.length === 0) throw new Error("paint: there is no shape in this model.");
  const split = all.map(apart);
  const [solid, cut] = [split.flatMap((s) => s.rest ?? []), split.flatMap((s) => s.cards ?? [])];
  const [rest, cards] = [solid.length ? join(...solid) : undefined, cut.length ? join(...cut) : undefined];
  const done = rest && change(rest, cards);
  const shaded = cards && shade ? shade(cards, rest) : cards;
  const at = { rest: 0, cards: 0 };
  const taken = (from: Shape | undefined, which: "rest" | "cards", had: Shape | undefined) => (from && had ? [new Shape(faces(from.mesh, at[which], (at[which] += had.mesh.starts.length - 1)))] : []);
  const parts = all.map((s, k) => new Shape(join(...taken(done, "rest", split[k]!.rest), ...taken(shaded, "cards", split[k]!.cards)).mesh, s.origin));
  let next = 0;
  const put = (x: Shape | Socket | Parts): Shape | Socket | Parts =>
    x instanceof Socket ? x : x instanceof Shape ? parts[next++]! : Object.fromEntries(Object.entries(x).map(([k, v]) => [k, put(v)]));
  return put(model) as T;
}

/** A shape as what has cards for its material, and the rest. */
function apart(s: Shape): { rest?: Shape; cards?: Shape } {
  const of = s.mesh.layers.find((l) => l.id === MATERIAL)?.data;
  const cut = of && [...of].map((k) => cutOut(materials[k]!));
  if (!cut?.includes(true)) return { rest: s };
  if (!cut.includes(false)) return { cards: s };
  const runs = (which: boolean) => cut.flatMap((c, f) => (c === which && cut[f - 1] !== which ? [f] : [])).map((from) => {
    let to = from;
    while (cut[to] === which) to++;
    return new Shape(faces(s.mesh, from, to));
  });
  return { rest: join(...runs(false)), cards: join(...runs(true)) };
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

interface Box { low: number[]; high: number[] }

/** How large its picture is, in pixels, and which blotches it gets. Without a size it is 1024, or 2048 where drawing would go soft. */
type Finish = { size?: number; seed?: number };

/** Finishes a model: paints all of it in one picture, with the grain of what each part is made of, soft shade where little light
 * comes, and as much wear as you say: grime in corners and where parts meet, edges rubbed bare, dirt near the ground, dull spots on
 * metal. `wear` goes from 0, as new, to 1, dug up. Glass and what glows stay as they are. A material keeps its name and can still
 * be recoloured. */
export function finish<T extends Shape | Parts>(model: T, wear?: number, options?: Finish): T;
export function finish<T extends Shape | Parts>(model: T, options?: Finish & { wear?: number }): T;
export function finish<T extends Shape | Parts>(model: T, first: number | (Finish & { wear?: number }) = {}, more: Finish = {}): T {
  const { wear = 0.35, size, seed = 0 } = typeof first === "number" ? { ...more, wear: first } : { ...first, ...more };
  if (!(wear >= 0 && wear <= 1)) throw new Error(`finish: a wear of ${wear} is not between 0, as new, and 1, dug up.`);
  const none = (): Box => ({ low: [Infinity, Infinity, Infinity], high: [-Infinity, -Infinity, -Infinity] });
  const measure = (x: Shape | Socket | Parts, box: Box): Box => {
    if (x instanceof Socket) return box;
    if (!(x instanceof Shape)) return Object.values(x).reduce((b, part) => measure(part, b), box);
    for (let a = 0; a < 3; a++) {
      box.low[a] = Math.min(box.low[a]!, x.bounds.low[a]!);
      box.high[a] = Math.max(box.high[a]!, x.bounds.high[a]!);
    }
    return box;
  };
  const span = (b: Box) => Math.hypot(...b.low.map((l, a) => b.high[a]! - l));
  const all = model instanceof Moving ? none() : measure(model, none());
  const pieces = model instanceof Moving || model instanceof Shape ? [] : Object.values(model as Parts).map((part) => measure(part, none())).filter((b) => b.low[0]! < Infinity);
  // Grain and wear are as large as the thing they are on. The pieces of a kit stand in a row, and none of them is as large as the row.
  const gap = (a: Box, b: Box) => Math.hypot(...[0, 1, 2].map((k) => Math.max(0, a.low[k]! - b.high[k]!, b.low[k]! - a.high[k]!)));
  const kit = pieces.length > 1 && pieces.every((a, i) => pieces.every((b, j) => i === j || gap(a, b) > span(all) * 0.002));
  const largest = kit ? pieces.reduce((a, b) => (span(b) > span(a) ? b : a)) : all;
  const big = span(largest);
  const low = all.low;
  const tall = largest.high[1]! - largest.low[1]!;
  return whole(model, (shapes, cards) => aged(shapes, { amount: wear, size, seed, big, low: low[1]!, tall, cards }), crowned);
}
