import { call, MATERIAL, op } from "./kernel.ts";
import type { Part } from "./glb.ts";
import { materials, type Point, type Shape } from "./shape.ts";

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
  const alone: string[] = [];
  for (const [i, { name, shape }] of all.entries()) {
    const r = call(op.measure, [], [], [shape.mesh]);
    const volume = r.f[6]!;
    const open = r.i[0]!;
    facts.push({ triangles: r.i[1]!, pieces: r.i[2]!, closed: !open });
    if (!open && volume < 0) notes.push(`${name} is inside out: its faces look inward.`);
    if (all.length > 1) {
      // Boxes that stay apart are certain to leave a gap. Ones that meet may still.
      const gap = Math.min(
        ...all.map(({ shape: other }, j) => {
          if (i === j) return Infinity;
          let sum = 0;
          for (let a = 0; a < 3; a++) sum += Math.max(0, shape.bounds.low[a]! - other.bounds.high[a]!, other.bounds.low[a]! - shape.bounds.high[a]!) ** 2;
          return Math.sqrt(sum);
        }),
      );
      if (gap > big * 0.002) alone.push(`${name} touches nothing: the nearest part is ${n(gap)} away.`);
    }
  }
  // Every part on its own is a kit laid out, not a model with something loose.
  if (alone.length === all.length && all.length > 1) notes.push("The parts all stand apart. That is right for a kit, and wrong for one model.");
  else notes.push(...alone);
  const ideas: string[] = [];
  const used = new Set(all.flatMap(({ shape }) => [...new Set(shape.mesh.layers.find((l) => l.id === MATERIAL)?.data ?? [0])]).map((k) => materials[k]!));
  const bare = [...used].filter((m) => !m.image && !m.finish && !m.glass && !m.glow.some((x) => x > 0));
  const metal = bare.filter((m) => m.metal > 0.5);
  if (bare.length && bare.length === [...used].filter((m) => !m.glass && !m.glow.some((x) => x > 0)).length)
    ideas.push(`${metal.length ? `The metal${metal[0]!.name ? ` "${metal[0]!.name}"` : ""} has one colour and one shine all over` : "Every surface has one shine all over"}, which looks flat. Unless it should look new, finish with \`worn(model, 0.5)\`.`);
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
