import { MATERIAL, NORMAL, UV } from "./kernel.ts";
import { pixelsOf } from "./png.ts";
import { cutOut, materials, type Shape } from "./shape.ts";

/** Sides a card is looked at from, all around. */
const SIDES = 12;

interface Sheets { flat: number; pixels: number; faces: number; dark: number; low: number[]; high: number[]; seen: number[] }

/** What is wrong with the leaf cards of a model: a picture too coarse for the size it is shown at, sheets that are a line from one side,
 * and a crown whose every sheet takes its own light. `size` is that of the whole model. */
export function cardNotes(all: { name: string; shape: Shape }[], size: number, n: (x: number) => string): string[] {
  const notes: string[] = [];
  for (const { name, shape } of all) {
    const { co, starts, corners, layers } = shape.mesh;
    const made = layers.find((l) => l.id === MATERIAL)?.data;
    if (!made || ![...new Set(made)].some((k) => cutOut(materials[k]!))) continue;
    const uv = layers.find((l) => l.id === UV)?.data;
    const lit = layers.find((l) => l.id === NORMAL)?.data;
    const kinds = new Map<number, Sheets>();
    for (let f = 0; f + 1 < starts.length; f++) {
      const m = materials[made[f]!]!;
      if (!cutOut(m) || !uv) continue;
      const s = kinds.get(made[f]!) ?? { flat: 0, pixels: 0, faces: 0, dark: 0, low: [Infinity, Infinity, Infinity], high: [-Infinity, -Infinity, -Infinity], seen: new Array<number>(SIDES).fill(0) };
      kinds.set(made[f]!, s);
      const [first, end] = [starts[f]!, starts[f + 1]!];
      const at = (c: number, a: number) => co[corners[c]! * 3 + a]!;
      const across = [0, 0, 0];
      let drawn = 0;
      for (let c = first; c < end; c++) {
        const d = c + 1 === end ? first : c + 1;
        for (let a = 0; a < 3; a++) {
          const [p, q] = [(a + 1) % 3, (a + 2) % 3];
          across[a]! += (at(c, p) * at(d, q) - at(c, q) * at(d, p)) / 2;
          s.low[a] = Math.min(s.low[a]!, at(c, a));
          s.high[a] = Math.max(s.high[a]!, at(c, a));
        }
        drawn += (uv[c * 2]! * uv[d * 2 + 1]! - uv[c * 2 + 1]! * uv[d * 2]!) / 2;
      }
      const { width, height } = pixelsOf(m.image!.png);
      s.flat += Math.hypot(...across);
      s.pixels += Math.abs(drawn) * width * height;
      s.faces++;
      if (!lit || !(Math.hypot(lit[first * 3]!, lit[first * 3 + 1]!, lit[first * 3 + 2]!) > 0)) s.dark++;
      for (let k = 0; k < SIDES; k++) s.seen[k]! += Math.abs(across[0]! * Math.cos((k * Math.PI) / SIDES) + across[2]! * Math.sin((k * Math.PI) / SIDES));
    }
    for (const [k, s] of kinds) {
      const card = `The card "${materials[k]!.image!.name}" in ${name}`;
      const pixel = Math.sqrt(s.flat / Math.max(s.pixels, 1e-9));
      if (pixel > size / 300) notes.push(`${card} is coarse: one pixel of its picture is ${n(pixel)} wide, which shows as blurred leaves. Give .card({ size: … }) twice as many pixels, or make a smaller twig and hang more copies.`);
      const [most, least] = [Math.max(...s.seen), Math.min(...s.seen)];
      const large = Math.hypot(...s.low.map((l, a) => s.high[a]! - l)) > size * 0.5;
      if (large && most > s.flat * 0.3 && least < most * 0.12) {
        const way = (s.seen.indexOf(least) * 180) / SIDES;
        const from = way < 23 || way > 157 ? "the side" : way > 67 && way < 113 ? "the front" : "one corner";
        notes.push(`${card} is only a line when seen from ${from}. Put copies across it, as in ring or .spin(90), or fold the twig along its stem before .card().`);
      }
      const pieces = s.faces / Math.max(1, sheet(shape, k));
      if (pieces >= 12 && s.dark > s.faces / 2) notes.push(`Each sheet of the card "${materials[k]!.image!.name}" in ${name} takes its own light, so the crown flickers as planes. Join the cards and end with .lit(), or .lit(ball(…)) for the form they belong to.`);
    }
  }
  return notes;
}

/** How many faces the first sheet of a card has. */
function sheet(shape: Shape, kind: number): number {
  const { corners, starts, layers } = shape.mesh;
  const made = layers.find((l) => l.id === MATERIAL)!.data;
  const seen = new Set<number>();
  let n = 0;
  for (let f = 0; f + 1 < starts.length; f++) {
    if (made[f] !== kind) continue;
    const own = corners.subarray(starts[f]!, starts[f + 1]!);
    if (n && !own.some((p) => seen.has(p))) break;
    own.forEach((p) => seen.add(p));
    n++;
  }
  return n;
}
