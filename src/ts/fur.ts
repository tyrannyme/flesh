// Fur that is seen close by, as games draw it: many small sheets with a picture of a tuft, laid over a skin like shingles, each following
// the way the hair grows. The sheets take the light of the skin they lie on, so that the coat shades as one soft form.

import { COLOR, maths, UV } from "./kernel.ts";
import { linear, mesh, random, Shape, type Color, type Material, type Point } from "./shape.ts";
import { png } from "./png.ts";
import { cross, dot, length, plus, unit } from "./spin.ts";

const [pow, sin, cos] = [maths("pow"), maths("sin"), maths("cos")];

export interface Fur {
  /** How long the hair is, in metres, or how long at each place. */
  long?: number | ((p: Point) => number);
  /** One colour, that at the root and that at the tip, or either by place, for stripes, a pale belly and dark paws. */
  color?: Tone | ((p: Point) => Tone);
  /** Which way the hair grows: a way, or one for each place. What of it goes into the skin is left out. */
  flow?: Point | ((p: Point, out: Point) => Point);
  /** How far it stands off: 0 lies flat, 1 stands on end. */
  lift?: number;
  /** Where it grows. Leave out the nose, the eyes and the paws. */
  where?: (p: Point) => boolean;
  /** At most so many triangles, eight for each tuft. */
  triangles?: number;
  /** Another number, other chance. */
  seed?: number;
}
type Tone = Color | readonly [root: Color, tip: Color];

const OPTIONS = ["long", "color", "flow", "lift", "where", "triangles", "seed"];
/** How many tufts the picture has side by side, and how large each is drawn. */
const [TUFTS, WIDE, HIGH] = [4, 128, 256];

/** Tufts side by side, their roots at the bottom: a few thick strands each that end in points, some shorter, all bent a little. */
let drawn: Material | undefined;
function tufts(): Material {
  if (drawn) return drawn;
  const chance = random(7);
  // Drawn three times as fine each way, the short strands over the long ones.
  const fine = 3;
  const [across, width] = [TUFTS * WIDE * fine, TUFTS * WIDE];
  const ink = new Float64Array(across * HIGH * fine);
  for (let k = 0; k < TUFTS; k++) {
    const strands = Array.from({ length: 8 }, (_, i) => {
      const side = ((i * 3) % 8) / 7;
      const out = Math.abs(side - 0.5) * 2;
      return { from: 0.13 + 0.74 * side, to: 0.5 + (side - 0.5) * chance(0.5, 0.95), bend: chance(-0.05, 0.05), long: (1 - 0.4 * out * out) * chance(0.72, 0.99), wide: chance(0.09, 0.13), light: chance(0.94, 1) };
    }).sort((a, b) => b.long - a.long);
    for (const s of strands)
      for (let y = 0; y < s.long * HIGH * fine - 0.5; y++) {
        const t = (y + 0.5) / (HIGH * fine) / s.long;
        const middle = s.from + (s.to - s.from) * t * (0.4 + 0.6 * t) + s.bend * sin(Math.PI * t);
        const half = s.wide * pow(1 - t, 0.62);
        const row = (HIGH * fine - 1 - y) * across + k * WIDE * fine;
        for (let x = Math.max(0, Math.ceil((middle - half) * WIDE * fine)); x < Math.min(1, middle + half) * WIDE * fine; x++) {
          // Darker toward its edges, so that strands stand apart.
          const off = (x / (WIDE * fine) - middle) / half;
          ink[row + x] = s.light * (1 - 0.1 * off * off);
        }
      }
  }
  const rgb = new Uint8Array(width * HIGH * 4);
  for (let k = 0; k < width * HIGH; k++) {
    let [sum, cover] = [0, 0];
    for (let y = 0; y < fine; y++) for (let x = 0; x < fine; x++) {
      const i = ink[(Math.floor(k / width) * fine + y) * across + (k % width) * fine + x]!;
      if (i) (sum += i), cover++;
    }
    const light = Math.round(255 * (cover ? sum / cover : 0.85));
    rgb.set([light, light, light, Math.round((255 * cover) / (fine * fine))], k * 4);
  }
  return (drawn = { name: "Fur", base: [1, 1, 1], rough: 0.85, metal: 0, glow: [0, 0, 0], glass: 0, double: false, cut: true, image: { name: "fur", png: png({ width, height: HIGH, rgb }) } });
}

/** Fur over a skin, as sheets of tufts: `fur(cat, { long: 0.06, color: ["#d9b98a", "#fbf0d8"], flow: [0, -0.3, -1], where: (p) => !face(p) })`.
 * Export it beside the skin, which has the colour of the roots, and let it follow the same bones. */
export function fur(skin: Shape, options: Fur = {}): Shape {
  if (!(skin instanceof Shape)) throw new Error("fur: say what it grows on first: fur(body, { long: 0.05 }).");
  const odd = Object.keys(options).find((k) => !OPTIONS.includes(k));
  if (odd) throw new Error(`fur: there is no "${odd}". It has ${OPTIONS.slice(0, -1).join(", ")} and ${OPTIONS.at(-1)}.`);
  if (!skin.mesh.corners.length) throw new Error("fur: the skin has no faces. Give it a shape to grow on, such as ball(0.2).");
  const big = Math.hypot(...skin.size);
  const { long = big * 0.09, color = ["#b9a07c", "#efe2c6"], flow = [0, -1, 0], lift = 0.3, where = () => true, triangles = 4000, seed = 1 } = options;
  const some = (x: number) => String(+x.toPrecision(2));
  if (!(lift >= 0 && lift <= 1)) throw new Error(`fur: lift is ${JSON.stringify(lift)}. It is from 0, flat on the skin, to 1, on end.`);
  if (!(triangles >= 80 && triangles <= 60000)) throw new Error(`fur: triangles is ${JSON.stringify(triangles)}. It is the most it may have, from 80 to 60000: a cat takes 4000.`);
  const reach = (p: Point) => {
    const l = typeof long === "function" ? long(p) : long;
    if (!(l >= 0 && l <= big)) throw new Error(`fur: long is ${JSON.stringify(l)}${typeof long === "function" ? ` at ${p.map(some).join(", ")}` : ""}. It is in metres, and this shape is ${some(big)} m across.`);
    return l;
  };
  const chance = random(seed);

  // Places spread evenly by chance: many by area, of which each keeps the others at a distance.
  const { co, starts, corners } = skin.mesh;
  const at = (c: number): Point => [co[corners[c]! * 3]!, co[corners[c]! * 3 + 1]!, co[corners[c]! * 3 + 2]!];
  const parts: { a: Point; b: Point; c: Point; upTo: number }[] = [];
  let area = 0;
  for (let f = 0; f + 1 < starts.length; f++)
    for (let c = starts[f]! + 1; c + 1 < starts[f + 1]!; c++) {
      const [a, b, d] = [at(starts[f]!), at(c), at(c + 1)];
      const middle: Point = [(a[0] + b[0] + d[0]) / 3, (a[1] + b[1] + d[1]) / 3, (a[2] + b[2] + d[2]) / 3];
      if (!where(middle) && !where(a) && !where(b) && !where(d)) continue;
      parts.push({ a, b, c: d, upTo: (area += length(cross(plus(b, a, -1), plus(d, a, -1))) / 2) });
    }
  const many = Math.floor(triangles / 8);
  const tried: Point[] = [];
  for (let k = 0; k < many * 8 && area > 0; k++) {
    const pick = chance() * area;
    let [low, high] = [0, parts.length - 1];
    while (low < high) { const mid = (low + high) >> 1; if (parts[mid]!.upTo < pick) low = mid + 1; else high = mid; }
    const { a, b, c } = parts[low]!;
    let [u, v] = [chance(), chance()];
    if (u + v > 1) [u, v] = [1 - u, 1 - v];
    const p = plus(plus(a, plus(b, a, -1), u), plus(c, a, -1), v);
    if (where(p) && reach(p) > big * 0.004) tried.push(p);
  }
  if (!tried.length) throw new Error(`fur: there is no place for it. Give it a patch where where(p) says yes and long is above ${some(big * 0.004)} m.`);
  let roots: Point[] = [];
  for (let apart = Math.sqrt((area * (tried.length / (many * 8))) / many) * 1.05; ; apart *= 0.93) {
    roots = spread(tried, apart, many);
    if (roots.length >= many * 0.92 || roots.length === tried.length || apart < big * 1e-4) break;
  }
  const step = Math.sqrt((area * (tried.length / (many * 8))) / roots.length);

  // Each lies along the skin, rises off it, and comes out from under the one before.
  const fine = big * 0.002;
  const out = (skin.near(roots, fine) as Point[]).map((q, k) => { const n = plus(q, roots[k]!, -1); return length(n) > 0 ? unit(n) : ([0, 1, 0] as Point); });
  const tufts4 = roots.map((p, k) => {
    const n = out[k]!;
    const grows = typeof flow === "function" ? flow(p, n) : flow;
    let d = plus(grows, n, -dot(grows, n));
    if (!(length(d) > 1e-6 * length(grows))) d = cross(n, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
    d = unit(d);
    const turn = chance(-0.3, 0.3);
    const side = cross(d, n);
    d = plus(plus([0, 0, 0], d, cos(turn)), side, sin(turn));
    return { p, n, d, side: cross(d, n), long: reach(p) * chance(0.8, 1.2), rise: Math.min(1, lift * chance(0.6, 1.4)), picture: Math.floor(chance() * TUFTS), flip: chance() < 0.5, light: chance(0.94, 1.05) };
  });
  const rows = [-0.16, 0.42, 1] as const;
  const laid = rows.map((t) => skin.near(tufts4.map((c) => plus(c.p, c.d, c.long * t * (1 - 0.5 * c.rise * Math.max(t, 0)))), 0) as Point[]);
  const [points, faces, uv, tones]: [Point[], number[][], number[], number[]] = [[], [], [], []];
  tufts4.forEach((c, k) => {
    const wide = Math.min(Math.max(step * 1.9, c.long * 0.4), c.long * 1.1) / 2;
    const places = rows.flatMap((t, r) => {
      const high = r === 0 ? -0.06 * c.long : Math.max(c.long * (0.05 + c.rise * (t * t * 0.75 + t * 0.2)), big * 0.0012);
      const mid = plus(laid[r]![k]!, c.n, high);
      return [plus(mid, c.side, -wide), plus(mid, c.side, wide)];
    });
    const tone = typeof color === "function" ? color(c.p) : color;
    const [root, tip] = (Array.isArray(tone) && tone.length === 2 ? tone : [tone, tone]) as [Color, Color];
    const [from, to] = [linear(root), linear(tip)];
    // A sheet has a back of its own, which takes the light as its front does. A game turns the light around on the back of a sheet without
    // one, and where the hair leans away, along the outline of a coat, that shows as a dark rim.
    for (const back of [false, true]) {
      const base = points.length;
      points.push(...places);
      for (let r = 0; r < 2; r++) {
        // Both begin at the same corner, so that they are cut into the same triangles.
        const face = back ? [[r, 0], [r + 1, 0], [r + 1, 1], [r, 1]] : [[r, 0], [r, 1], [r + 1, 1], [r + 1, 0]];
        faces.push(face.map(([a, b]) => base + a! * 2 + b!));
        for (const [a, b] of face) {
          const x = (c.flip ? 1 - b! : b!) * 0.98 + 0.01;
          uv.push((c.picture + x) / TUFTS, 0.005 + 0.99 * [0, 0.5, 1][a!]!);
          const t = [0, 0.55, 1][a!]!;
          for (let q = 0; q < 3; q++) tones.push(Math.min(1, (from[q]! + (to[q]! - from[q]!) * t) * c.light));
          tones.push(1);
        }
      }
    }
  });
  const sheets = mesh(points, faces).of(tufts());
  const kept = sheets.mesh.layers;
  return new Shape({ ...sheets.mesh, layers: [...kept, { id: UV, on: 2, width: 2, mixes: true, data: Float64Array.from(uv) }, { id: COLOR, on: 2, width: 4, mixes: true, data: Float64Array.from(tones) }] }, skin.origin).lit(skin);
}

/** Of these places, in their order, those that are at least this far from all before them, and at most so many. */
function spread(all: readonly Point[], apart: number, most: number): Point[] {
  const cells = new Map<string, Point[]>();
  const cell = (p: Point) => p.map((x) => Math.floor(x / apart)) as [number, number, number];
  const kept: Point[] = [];
  for (const p of all) {
    if (kept.length >= most) break;
    const [x, y, z] = cell(p);
    let free = true;
    for (let a = -1; a <= 1 && free; a++) for (let b = -1; b <= 1 && free; b++) for (let c = -1; c <= 1 && free; c++)
      for (const q of cells.get(`${x + a},${y + b},${z + c}`) ?? []) if (length(plus(p, q, -1)) < apart) { free = false; break; }
    if (!free) continue;
    kept.push(p);
    const key = `${x},${y},${z}`;
    cells.set(key, [...(cells.get(key) ?? []), p]);
  }
  return kept;
}
