import { call, MATERIAL, op } from "./kernel.ts";
import type { Part } from "./glb.ts";
import type { Moving } from "./motion.ts";
import { type Pixels, unpng } from "./png.ts";
import { join, materials, type Point, type Shape, type Texture } from "./shape.ts";

export const flat = (parts: Part[], above = ""): { name: string; shape: Shape }[] =>
  parts.flatMap((p) => [...(p.shape ? [{ name: above + p.name, shape: p.shape }] : []), ...flat(p.parts, `${above}${p.name}.`)]);

/** A length people can read, to the millimetre or finer on something small. */
export const metres = (x: number, size = 1): string => {
  const digits = size < 0.02 ? 4 : size < 10 ? 3 : 2;
  return String(+x.toFixed(digits));
};

export interface Report {
  size: readonly [number, number, number];
  parts: { name: string; size: readonly [number, number, number]; low: number; high: number; triangles: number; pieces: number; closed: boolean; materials: string[]; origin: Point }[];
  /** What is probably not meant, in plain words. */
  notes: string[];
  /** What would make it better. */
  ideas: string[];
}

type Box = { low: Point; high: Point };

/** How far apart two boxes are. Ones that stay apart are certain to leave a gap. Ones that meet may still. */
const between = (a: Box, b: Box): number => Math.hypot(...[0, 1, 2].map((k) => Math.max(0, a.low[k]! - b.high[k]!, b.low[k]! - a.high[k]!)));

/** The pieces of a kit: its parts, each with all it holds, when they stand apart from each other. Nothing for a model whose parts
 * meet. */
export function kitOf(parts: Part[]): Part[] | undefined {
  // A finished file may have parts with nothing in them.
  const full = parts.filter((p) => flat([p]).length);
  if (full.length < 2) return undefined;
  const each = full.map((p) => {
    const all = flat([p]).map((q) => q.shape.bounds);
    const far = (end: "low" | "high", pick: (...x: number[]) => number) => [0, 1, 2].map((a) => pick(...all.map((b) => b[end][a]!))) as unknown as Point;
    return { low: far("low", Math.min), high: far("high", Math.max) };
  });
  const big = Math.max(...[0, 1, 2].map((a) => Math.max(...each.map((b) => b.high[a]!)) - Math.min(...each.map((b) => b.low[a]!))));
  return each.every((a, i) => each.every((b, j) => i === j || between(a, b) > big * 0.002)) ? full : undefined;
}

/** What nobody means: pieces in the air, two surfaces in one place, faces that look inward. */
function faults(all: { name: string; shape: Shape }[], n: (x: number) => string): string[] {
  const { mesh } = join(...all.map((p) => p.shape));
  const ends: number[] = [];
  for (const { shape } of all) ends.push((ends.at(-1) ?? 0) + shape.mesh.starts.length - 1);
  const part = (face: number) => all[ends.findIndex((e) => face < e)]!.name;
  const made = mesh.layers.find((l) => l.id === MATERIAL)?.data;
  const look = (face: number) => materials[made ? made[face]! : 0]!;
  const clear = [...new Set(made ?? [])].filter((k) => materials[k]!.glass > 0);
  const r = call(op.judge, [], [clear.length, ...clear], [mesh]);
  const spot = () => [r.num(), r.num(), r.num()] as const;
  const place = (p: readonly number[]) => p.map((x) => +x.toFixed(3)).join(", ");
  const [loose, shared, wrong] = [r.int(), r.int(), r.int()];
  const said: string[] = [];
  const more = (list: string[], what: string) => said.push(...list.slice(0, 4), ...(list.length > 4 ? [`${list.length - 4} more ${what}.`] : []));

  const air: string[] = [];
  for (let k = 0; k < loose; k++) {
    const [pieces, of, near] = [r.int(), part(r.int()), r.int()];
    const [gap, at] = [r.num(), spot()];
    const above = r.num();
    const [low, high] = [spot(), spot()];
    const middle = place(low.map((l, a) => (l + high[a]!) / 2));
    const rest = near < 0 ? "" : ` The nearest is ${part(near) === of ? "the rest of it" : part(near)}, ${n(gap)} away at ${place(at)}.`;
    air.push(`${pieces === 1 ? "A piece" : `${pieces} pieces`} of ${of} around ${middle} hang${pieces === 1 ? "s" : ""} in the air, ${n(above)} above the ground.${rest} Make them meet.`);
  }
  more(air, "groups hang in the air");

  const opened = new Map<Texture, Pixels>();
  /** The stored colour of a face at a place: what was painted on it, and its material. */
  const seen = (face: number, [red, green, blue, u, v]: readonly number[]) => {
    const { base, image } = look(face);
    const share = (t: Texture) => {
      const { width, height, rgba } = opened.get(t) ?? opened.set(t, unpng(t.png)).get(t)!;
      const at = (Math.min(Math.floor((1 - v! - Math.floor(1 - v!)) * height), height - 1) * width + Math.min(Math.floor((u! - Math.floor(u!)) * width), width - 1)) * 4;
      return [0, 1, 2].map((q) => (rgba[at + q]! / 255) ** 2.2);
    };
    const by = image ? share(image) : [1, 1, 1];
    return [red!, green!, blue!].map((c, q) => (c * base[q]! * by[q]!) ** (1 / 2.2));
  };
  const pairs = new Map<string, { a: string; b: string; area: number; most: number; at: readonly number[]; places: number }>();
  for (let k = 0; k < shared; k++) {
    const [a, b] = [r.int(), r.int()];
    const at = spot();
    const area = r.num();
    const [one, other] = [0, 1].map(() => [r.num(), r.num(), r.num(), r.num(), r.num()]) as [number[], number[]];
    const [p, q] = [seen(a, one), seen(b, other)];
    // Nobody sees which of two like surfaces is in front.
    if (p.every((x, c) => Math.abs(x - q[c]!) < 0.06)) continue;
    const names = [part(a), part(b)].sort();
    const key = names.join("\n");
    const known = pairs.get(key);
    if (!known) pairs.set(key, { a: names[0]!, b: names[1]!, area, most: area, at, places: 1 });
    else {
      known.area += area;
      known.places++;
      if (area > known.most) [known.most, known.at] = [area, at];
    }
  }
  const half = Math.hypot(...[0, 1, 2].map((a) => Math.max(...all.map((p) => p.shape.bounds.high[a]!)) - Math.min(...all.map((p) => p.shape.bounds.low[a]!)))) / 2;
  more(
    [...pairs.values()]
      // Less than this is a sliver along an edge.
      .filter((p) => p.area > (half * 0.01) ** 2 * 0.06)
      .sort((p, q) => q.area - p.area)
      .map((p) => `${p.a === p.b ? `Two pieces of ${p.a}` : `${p.a} and ${p.b}`} lie in one plane in two colours at ${place(p.at)}, which flickers in a game. Move one ${n(Math.max(half / 400, 0.0005))} or more in or out.`),
    "pairs lie in one plane",
  );

  const inward: string[] = [];
  for (let k = 0; k < wrong; k++) {
    const [face, odd, closed] = [r.int(), r.int(), r.int()];
    const c = [...mesh.corners.subarray(mesh.starts[face]!, mesh.starts[face + 1]!)];
    const at = place([0, 1, 2].map((a) => c.reduce((s, v) => s + mesh.co[v * 3 + a]!, 0) / c.length));
    if (odd) inward.push(`Some faces of ${part(face)} look the other way than those beside them, such as at ${at}. List their points counter-clockwise from outside.`);
    else if (closed) inward.push(`A piece of ${part(face)} is inside out, at ${at}: its faces look inward, so a game shows holes.`);
  }
  more(inward, "pieces look inward");
  return said;
}

/** The groups of pieces that hang in the air though something is near, and how far off that is. */
function apart(all: { name: string; shape: Shape }[]): { part: string; from: string; gap: number }[] {
  const { mesh } = join(...all.map((p) => p.shape));
  const ends: number[] = [];
  for (const { shape } of all) ends.push((ends.at(-1) ?? 0) + shape.mesh.starts.length - 1);
  const part = (face: number) => all[ends.findIndex((e) => face < e)]!.name;
  const r = call(op.judge, [], [0], [mesh]);
  const [loose] = [r.int(), r.int(), r.int()];
  const out: { part: string; from: string; gap: number }[] = [];
  for (let k = 0; k < loose; k++) {
    const [, of, near] = [r.int(), part(r.int()), r.int()];
    const gap = r.num();
    for (let q = 0; q < 10; q++) r.num();
    if (near >= 0) out.push({ part: of, from: part(near) === of ? "the rest of it" : part(near), gap });
  }
  return out;
}

/** Measures a finished model, and names what looks like a mistake. */
export function check(parts: Part[]): Report {
  const all = flat(parts);
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (const { shape } of all)
    for (let a = 0; a < 3; a++) {
      low[a] = Math.min(low[a]!, shape.bounds.low[a]!);
      high[a] = Math.max(high[a]!, shape.bounds.high[a]!);
    }
  const size = [high[0]! - low[0]!, high[1]! - low[1]!, high[2]! - low[2]!] as const;
  const big = Math.max(...size);
  const notes: string[] = [];
  const facts: { triangles: number; pieces: number; closed: boolean }[] = [];
  const n = (x: number) => `${metres(x, big)} m`;
  if (Math.abs(low[1]!) > big * 0.005) notes.push(low[1]! < 0 ? `The model reaches ${n(-low[1]!)} below the ground.` : `The model floats ${n(low[1]!)} above the ground.`);
  for (const { shape } of all) {
    const r = call(op.measure, [], [], [shape.mesh]);
    facts.push({ triangles: r.i[1]!, pieces: r.i[2]!, closed: !r.i[0] });
  }
  if (kitOf(parts)) notes.push("The parts all stand apart. That is right for a kit, and wrong for one model.");
  else if (all.length > 1)
    for (const [i, { name, shape }] of all.entries()) {
      const gap = Math.min(...all.map(({ shape: other }, j) => (i === j ? Infinity : between(shape.bounds, other.bounds))));
      if (gap > big * 0.002) notes.push(`${name} touches nothing: the nearest part is ${n(gap)} away.`);
    }
  notes.push(...faults(all, n));
  const ideas: string[] = [];
  const used = new Set(all.flatMap(({ shape }) => [...new Set(shape.mesh.layers.find((l) => l.id === MATERIAL)?.data ?? [0])]).map((k) => materials[k]!));
  const bare = [...used].filter((m) => !m.image && !m.finish && !m.glass && !m.glow.some((x) => x > 0));
  const metal = bare.filter((m) => m.metal > 0.5);
  if (bare.length && bare.length === [...used].filter((m) => !m.glass && !m.glow.some((x) => x > 0)).length)
    ideas.push(`${metal.length ? `The metal${metal[0]!.name ? ` "${metal[0]!.name}"` : ""} has one colour and one shine all over` : "Every surface has one shine all over"}, which looks flat. Say what each part is made of, as in \`.color("#8a5a34").wood()\`, and end with \`finish({ … }, 0.35)\`.`);
  return {
    size,
    ideas,
    parts: all.map(({ name, shape }, i) => ({
      name, size: shape.size, low: shape.bounds.low[1], high: shape.bounds.high[1], ...facts[i]!, origin: shape.origin,
      materials: [...new Set(shape.mesh.layers.find((l) => l.id === MATERIAL)?.data ?? [0])].map((k) => materials[k]!.name).filter(Boolean),
    })),
    notes,
  };
}

/** Moments of each clip that are looked at. */
const LOOKS = 8;

/** What only goes wrong while a model moves: what sinks into the ground, and what comes off the rest. */
export function strays(motion: Moving): string[] {
  const rest = flat(motion.still);
  const size = Math.hypot(...[0, 1, 2].map((a) => Math.max(...rest.map((p) => p.shape.bounds.high[a]!)) - Math.min(...rest.map((p) => p.shape.bounds.low[a]!))));
  const n = (x: number) => `${metres(x, size)} m`;
  const list = (names: string[]) => (names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(" and "));
  const before = new Set(apart(rest).map((l) => l.part));
  const said: string[] = [];
  for (const { name } of motion.clips) {
    const long = motion.long(name);
    const low = new Map<string, { by: number; at: number }>();
    const off = new Map<string, { by: number; at: number; from: string }>();
    for (let k = 0; k < LOOKS; k++) {
      const at = (long * k) / LOOKS;
      const now = flat(motion.at(name, at));
      now.forEach(({ name: part, shape }, i) => {
        const by = Math.min(0, rest[i]!.shape.bounds.low[1]) - shape.bounds.low[1];
        if (by > size * 0.01 && by > (low.get(part)?.by ?? 0)) low.set(part, { by, at });
      });
      for (const { part, from, gap } of apart(now)) if (gap > size * 0.01 && !before.has(part) && gap > (off.get(part)?.by ?? 0)) off.set(part, { by: gap, at, from });
    }
    const worst = <T extends { by: number }>(all: Map<string, T>) => [...all.values()].reduce((a, b) => (b.by > a.by ? b : a));
    if (low.size) {
      const { by, at } = worst(low);
      said.push(`In the clip ${name}, ${list([...low.keys()])} go${low.size > 1 ? "" : "es"} ${n(by)} into the ground, at ${+at.toFixed(2)} s.`);
    }
    if (off.size) {
      const { by, at, from } = worst(off);
      said.push(`In the clip ${name}, ${list([...off.keys()])} come${off.size > 1 ? "" : "s"} off ${from}, by ${n(by)} at ${+at.toFixed(2)} s.`);
    }
  }
  return said;
}
