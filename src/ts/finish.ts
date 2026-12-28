import { Moving } from "./motion.ts";
import { Socket } from "./socket.ts";
import { aged, crowned, cutOut, drawn, faces, join, parted, Shape, SUN, unit, unlit, type Color, type Here, type Ink, type Material, type Point } from "./shape.ts";

/** Parts by name, as a script exports them. */
export type Parts = { [name: string]: Shape | Socket | Parts };

/** Paints a whole model in one picture, whatever its parts: `paint(model, (p, here) => …, 1024)`. As `shape.paint`, where `here`
 * also feels the parts beside it. */
export function paint<T extends Shape | Parts>(model: T, f: (p: Point, here: Here) => Ink, size: number | { size: number; reach?: number; hard?: boolean } = 1024): T {
  return whole(model, (all) => all.paint(f, size));
}

/** Does something to the surface of all shapes of a model at once, and takes them apart again. Cards keep the picture that all copies
 * share: they are only given to `change`, and to `shade`. */
function whole<T extends Shape | Parts>(model: T, change: (all: Shape, cards?: Shape) => Shape, shade?: (cards: Shape, rest?: Shape) => Shape, aside: (m: Material) => boolean = () => false): T {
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
  // What a finished file has around it stays as it is.
  const split = all.map((s) => {
    const { rest, those: lines } = parted(s, (m) => !!m.line || aside(m));
    const { rest: solid, those: cards } = rest ? parted(rest, cutOut) : {};
    return { rest: solid, cards, lines };
  });
  const [solid, cut] = [split.flatMap((s) => s.rest ?? []), split.flatMap((s) => s.cards ?? [])];
  const [rest, cards] = [solid.length ? join(...solid) : undefined, cut.length ? join(...cut) : undefined];
  const done = rest && change(rest, cards);
  const shaded = cards && shade ? shade(cards, rest) : cards;
  const at = { rest: 0, cards: 0 };
  const taken = (from: Shape | undefined, which: "rest" | "cards", had: Shape | undefined) => (from && had ? [new Shape(faces(from.mesh, at[which], (at[which] += had.mesh.starts.length - 1)))] : []);
  const parts = all.map((s, k) => new Shape(join(...taken(done, "rest", split[k]!.rest), ...taken(shaded, "cards", split[k]!.cards), ...(split[k]!.lines ? [split[k]!.lines!] : [])).mesh, s.origin));
  let next = 0;
  const put = (x: Shape | Socket | Parts): Shape | Socket | Parts =>
    x instanceof Socket ? x : x instanceof Shape ? parts[next++]! : Object.fromEntries(Object.entries(x).map(([k, v]) => [k, put(v)]));
  return put(model) as T;
}

interface Box { low: number[]; high: number[] }

/** How large a model is, or the largest piece of a kit, from corner to corner and upward, and where it stands. */
function measured(model: Shape | Parts): { big: number; low: number; tall: number } {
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
  const low = all.low[1]!;
  const tall = largest.high[1]! - largest.low[1]!;
  return { big, low, tall };
}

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
  const { big, low, tall } = measured(model);
  return whole(model, (shapes, cards) => aged(shapes, { amount: wear, size, seed, big, low, tall, cards }), crowned);
}

/** Draws a model in the flat tones of a comic, in the place of `finish`: each part's own colour, one darker and cooler tone with a hard edge where the
 * sun doesn't reach, and a dark line around it all. A game shows it so whatever its lamps do. `light` is the way toward the sun,
 * `shade` what is left of a colour in the dark tone, and `line` how wide the line is on the whole, in metres: 0 leaves it out. Glass and what glows stay as they are. */
export function comic<T extends Shape | Parts>(model: T, { light = SUN, shade = "#a3a7ba", line, ink, size = 2048 }: { light?: Point; shade?: Color; line?: number; ink?: Color; size?: number } = {}): T {
  if (line !== undefined && !(line >= 0 && Number.isFinite(line))) throw new Error(`comic: a line ${line} m wide can't be drawn. Give it 0 or more, or leave it out.`);
  const { big } = measured(model);
  const toward = unit(light);
  const done = whole(model, (all) => drawn(all, { size, light: toward, shade, reach: big * 0.25, lift: big * 0.003 }), unlit, (m) => m.glass > 0 || !!m.pane || m.glow.some((x) => x > 0));
  const lined = (x: Shape | Socket | Parts): Shape | Socket | Parts =>
    x instanceof Socket ? x : x instanceof Shape ? x.outline(line ?? big * 0.004, ink, toward) : Object.fromEntries(Object.entries(x).map(([k, v]) => [k, lined(v)]));
  return lined(done) as T;
}
