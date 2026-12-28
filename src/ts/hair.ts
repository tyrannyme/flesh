import { Solids } from "./inside.ts";
import { call, COLOR, maths, op, type Mesh } from "./kernel.ts";
import { curve, join, mesh, mix, random, Shape, type Color, type Mixed, type Point } from "./shape.ts";
import { cross, dot, length, plus, unit } from "./spin.ts";

const [sin, cos, acos, atan2] = [maths("sin"), maths("cos"), maths("acos"), maths("atan2")];
const RAD = Math.PI / 180;

export type HairStyle = "long" | "bob" | "short" | "ponytail";
export type Bangs = boolean | "straight" | "side" | "curtain";
export type Parting = "none" | "left" | "middle" | "right";
export interface Hair {
  style?: HairStyle;
  /** What the hair falls over: the body, the shoulders, a collar. A shape, or a list of them. */
  over?: Shape | readonly Shape[];
  /** From the root to the tip of the longest locks, in metres. Of a ponytail, how long the tail is. */
  length?: number;
  /** A fringe: `straight` down to the brows, swept to one `side`, or a `curtain` that opens in the middle. */
  bangs?: Bangs;
  /** Where it is parted, as the figure sees it: `left` is +X. */
  parting?: Parting;
  /** How far it stands off the skull, in metres. */
  volume?: number;
  /** How many locks lie around the head in the outer layer. */
  locks?: number;
  /** How many thin strands leave the mass and go their own way. */
  loose?: number;
  /** How uneven the ends are: 0 is cut straight, 1 is wild. */
  ragged?: number;
  /** One colour, or that at the root and that at the tip. */
  color?: Color | readonly [root: Color, tip: Color];
  /** A band of light across the locks around the crown, as comics draw it, in this colour. */
  shine?: Color;
  /** The band around a ponytail. */
  tie?: Color;
  /** How high the brows are, in metres above the ground: y. The rest of the hairline goes by it. */
  brow?: number;
  /** How far the hair begins above the brows, in metres, and how far below them it ends at the neck. */
  hairline?: number;
  nape?: number;
  /** At most so many triangles. */
  triangles?: number;
  /** Another number, other chance. */
  seed?: number;
}
export interface Lock {
  /** How wide it is where it is widest, and how thick, in metres. */
  wide?: number;
  thick?: number;
  /** The way its flat side looks, or the shape it lies on. */
  up?: Point | Shape;
  /** Ridges along its back: 1 or 2, and 0 for a smooth one. */
  ridges?: 0 | 1 | 2;
  /** Where along it the end begins to narrow: 0.5 is a long point, 0.85 a blunt one. */
  taper?: number;
  color?: Color | readonly [root: Color, tip: Color];
}

// ---------- one lock

/** The section of a lock, from one edge over its back to the other and then along its inner side: how far across, -1 to 1, and how high. Fewer
 * points make a lighter one. */
const BACKS: Record<0 | 1 | 2, readonly (readonly [number, number])[]>[] = [
  {
    0: [[-1, 0], [-0.72, 0.6], [-0.3, 0.95], [0.3, 0.95], [0.72, 0.6], [1, 0]],
    1: [[-1, 0], [-0.7, 0.5], [-0.32, 0.72], [0.08, 1], [0.6, 0.62], [1, 0]],
    2: [[-1, 0], [-0.74, 0.62], [-0.4, 0.96], [-0.02, 0.68], [0.36, 1], [0.72, 0.62], [1, 0]],
  },
  { 0: [[-1, 0], [-0.45, 0.85], [0.45, 0.85], [1, 0]], 1: [[-1, 0], [-0.55, 0.6], [0.1, 1], [1, 0]], 2: [[-1, 0], [-0.5, 0.9], [-0.02, 0.62], [0.45, 0.95], [1, 0]] },
  { 0: [[-1, 0], [0, 1], [1, 0]], 1: [[-1, 0], [0.1, 1], [1, 0]], 2: [[-1, 0], [0, 1], [1, 0]] },
];
/** The inner side is a little hollow, as a tile is, or it would go through what it lies on. */
const HOLLOW = 0.12;

/** One lock before it has points: its rings from the root to the tip. */
interface Strand {
  /** The place `across` it, -1 to 1, at a share of its length. */
  at: (t: number, across: number) => Point;
  out: (t: number, across: number) => Point;
  /** How thick it is there. */
  thick: (t: number) => number;
  /** How far the whole lock lies off that line. */
  off: (t: number, across: number) => number;
  ridges: 0 | 1 | 2;
  long: number;
  tint: (t: number, across: number) => Color;
  /** Where the light begins and ends along it, and its colour. */
  shine?: { from: number; to: number; color: Color };
  plain?: boolean;
  /** Begins thin, for one that comes out from between others. */
  slim?: boolean;
  /** One colour all along, so far from that of the root to that of the tip. */
  even?: number;
}

/** How fine locks are made: how many rings for each lock, and which section. */
interface Fine { bend: number; section: number }
const FINE: Fine[] = [
  { bend: 13, section: 0 }, { bend: 16, section: 0 }, { bend: 19, section: 0 }, { bend: 22, section: 0 }, { bend: 22, section: 1 }, { bend: 28, section: 1 },
  { bend: 36, section: 1 }, { bend: 36, section: 2 }, { bend: 50, section: 2 }, { bend: 70, section: 2 },
];

/** Where the rings of a lock go: closer where it bends, and close to the tip. `bend` is how many degrees one step may turn. */
function stations(s: Strand, bend: number): number[] {
  const steps = 48;
  const p = Array.from({ length: steps + 1 }, (_, k) => plus(s.at(k / steps, 0), s.out(k / steps, 0), s.off(k / steps, 0)));
  const worth = [0];
  for (let k = 1; k <= steps; k++) {
    const turn = k < steps ? acos(Math.min(1, Math.max(-1, dot(unit(plus(p[k]!, p[k - 1]!, -1)), unit(plus(p[k + 1]!, p[k]!, -1)))))) / RAD : 0;
    // A turn sharper than any lock makes is a wrinkle, and gets no more rings than a turn.
    worth.push(worth[k - 1]! + Math.min(turn, bend) / bend + (70 / bend) / steps + (k / steps > 0.72 ? (28 / bend) / steps / 0.28 : 0));
  }
  const n = Math.max(3, Math.round(worth[steps]!) + 1);
  const out = [0];
  for (let i = 1, k = 0; i < n; i++) {
    const want = (worth[steps]! * i) / n;
    while (worth[k + 1]! < want) k++;
    out.push((k + (want - worth[k]!) / (worth[k + 1]! - worth[k]!)) / steps);
  }
  return out;
}

/** All locks in one mesh, each a closed solid of its own, with a colour for each corner. */
class Heap {
  points: Point[] = [];
  faces: number[][] = [];
  /** For each face, that of each of its corners. */
  tones: Color[][] = [];
  /** Moves a point of a lock, past its root, off what it may not go through. */
  off: (p: Point) => Point = (p) => p;
  put(face: number[], tones: Color[]) {
    this.faces.push(face), this.tones.push(tones);
  }
  /** Gives back how much room it takes, in cubic metres. One that turns over on its way, so that a good part of it is inside out, takes none. */
  add(s: Strand, { bend, section: given }: Fine): number {
    const section = s.plain ? Math.max(given, 1) : given;
    const back = BACKS[section]![s.ridges];
    const ring = [...back.map(([x, h]) => [x, h] as const), ...(section < 2 ? ([[0.45, -HOLLOW], [-0.45, -HOLLOW]] as const) : [])];
    let ts = stations(s, bend);
    if (s.shine) {
      const { from, to } = s.shine;
      const apart = 0.35 * (to - from);
      ts = [...ts.filter((t) => Math.abs(t - from) > apart && Math.abs(t - to) > apart && !(t > from && t < to)), from, to].sort((a, b) => a - b);
    }
    const n = ring.length;
    const base = this.points.length;
    const spot = (t: number, [x, h]: readonly [number, number]) => plus(s.at(t, x), s.out(t, x), s.off(t, x) + s.thick(t) * h);
    /** The band of light runs to a point at both sides of the lock. */
    const slid = (t: number, x: number) => {
      if (!s.shine || (t !== s.shine.from && t !== s.shine.to)) return t;
      const half = (s.shine.to - s.shine.from) / 2;
      return t + (t === s.shine.from ? 1 : -1) * half * (t === s.shine.from ? 0.1 + 0.35 * x * x : 0.6 * x * x);
    };
    for (const t of ts) for (const p of ring) {
      const at = spot(slid(t, p[0]), p);
      this.points.push(t < 0.2 ? at : this.off(at));
    }
    const first = this.faces.length;
    const tip = this.points.push(this.off(plus(s.at(1, 0), s.out(1, 0), s.off(1, 0)))) - 1;
    const lit = (k: number, i: number) => s.shine && ts[k] === s.shine.from && i < back.length - 1 ? s.shine.color : undefined;
    for (let k = 0; k + 1 < ts.length; k++)
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const all = [[k, i], [k, j], [k + 1, j], [k + 1, i]] as const;
        this.put(all.map(([a, b]) => base + a * n + b), all.map(([a, b]) => lit(k, i) ?? s.tint(ts[a]!, ring[b]![0])));
      }
    const last = ts.length - 1;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.put([base + last * n + i, base + last * n + j, tip], [s.tint(ts[last]!, ring[i]![0]), s.tint(ts[last]!, ring[j]![0]), s.tint(1, 0)]);
    }
    this.put(Array.from({ length: n }, (_, i) => base + n - 1 - i), Array.from({ length: n }, (_, i) => s.tint(0, ring[n - 1 - i]![0])));
    // Which edge comes first depends on the way the sheet was laid. Faces look outward either way.
    const middle = this.points[base]!;
    let size = 0;
    for (const f of this.faces.slice(first))
      for (let c = 1; c + 1 < f.length; c++) {
        const [a, b, d] = [f[0]!, f[c]!, f[c + 1]!].map((v) => plus(this.points[v]!, middle, -1)) as [Point, Point, Point];
        size += dot(a, cross(b, d));
      }
    if (size < 0) for (let f = first; f < this.faces.length; f++) this.faces[f]!.reverse(), this.tones[f]!.reverse();
    // The room between one ring and the next, by which way round the ring goes.
    const room = { out: 0, in: 0 };
    ts.forEach((_, k) => {
      const [from, to] = [this.points[base + k * n]!, this.points[k + 1 < ts.length ? base + (k + 1) * n : tip]!];
      let area: Point = [0, 0, 0];
      for (let i = 1; i + 1 < n; i++) area = plus(area, cross(plus(this.points[base + k * n + i]!, from, -1), plus(this.points[base + k * n + i + 1]!, from, -1)));
      const much = dot(area, plus(to, from, -1));
      room[much > 0 ? "out" : "in"] += Math.abs(much);
    });
    return Math.min(room.out, room.in) > 0.3 * Math.max(room.out, room.in) ? 0 : Math.abs(size) / 6;
  }
  shape(): Shape {
    let k = 0;
    const tones = this.tones.flat();
    return mesh(this.points, this.faces).paint(() => tones[k++]!).smooth(58);
  }
}

/** Which pieces of a mesh lie in one plane where it shows, by their numbers: so many points and faces each, one after the other. */
function touching(m: Mesh, points: readonly number[], faces: readonly number[]): [number, number][] {
  const r = call(op.flush, [1, 1, 1], [points.length, ...points.flatMap((v, k) => [v, faces[k]!, 1]), 1, 0, -1, 0], [{ ...m, layers: m.layers.filter((l) => l.id === COLOR) }]);
  r.num();
  return Array.from({ length: r.int() }, () => {
    const pair: [number, number] = [r.int(), r.int()];
    const same = [r.int(), r.int(), r.int(), r.int()][3];
    for (let k = 0; k < 7; k++) r.num();
    return [pair, same] as const;
  }).flatMap(([pair, same]) => (same || pair[0] === pair[1] ? [] : [pair]));
}

const clamp = (x: number, low = 0, high = 1) => Math.min(Math.max(x, low), high);
const ease = (x: number) => { const t = clamp(x); return t * t * (3 - 2 * t); };
const between = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const pairOf = (c: Color | readonly [Color, Color]): [Color, Color] => (Array.isArray(c) && c.length === 2 ? [c[0] as Color, c[1] as Color] : [c as Color, c as Color]);

/** How wide a lock is along its length, as a share of its greatest width: full at the root, then narrowing on a round curve to a point. */
const narrows = (t: number, from: number) => {
  const x = clamp((t - from) / (1 - from));
  return (0.86 + 0.14 * ease(t / 0.25)) * (1 - x * x * (0.55 + 0.45 * x));
};

// ---------- a sheet of hair, which locks are cut from

/** Lines side by side that hair follows, each the same steps apart along it. */
class Sheet {
  readonly step: number;
  readonly lines: Point[][];
  readonly outs: Point[][];
  /** `ways` say which side is out where the lines lie too close together to tell. */
  constructor(paths: readonly (readonly Point[])[], far: number, outside: (p: Point) => Point, steps = 64) {
    this.step = far / steps;
    this.lines = paths.map((p) => evenly(p, this.step, steps + 1));
    const raw = this.lines.map((line, i) => line.map((p, k): Point => {
      const down = plus(line[Math.min(k + 1, steps)]!, line[Math.max(k - 1, 0)]!, -1);
      const [a, b] = [this.lines[Math.max(i - 1, 0)]![k]!, this.lines[Math.min(i + 1, paths.length - 1)]![k]!];
      const side = plus(b, a, -1);
      const guess = outside(p);
      const flat = cross(side, down);
      const sure = length(flat) / Math.max(length(down), 1e-12);
      const way = unit(plus(guess, unit(down), -dot(guess, unit(down))));
      if (!(sure > 1e-6)) return way;
      const n = plus([0, 0, 0], flat, (dot(flat, guess) < 0 ? -1 : 1) / length(flat));
      return unit(plus(plus([0, 0, 0], way, 0.35), n, clamp(sure / (this.step * 0.5))));
    }));
    this.outs = raw.map((line, i) => line.map((_, k) => {
      let sum: Point = [0, 0, 0];
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) sum = plus(sum, raw[clamp(i + a, 0, raw.length - 1)]![clamp(k + b, 0, steps)]!);
      return unit(sum);
    }));
  }
  /** `u` is 0 at the first line and 1 at the last, and may go a little beyond. `d` is metres from the root. */
  #mixed(grid: Point[][], u: number, d: number): Point {
    const x = u * (grid.length - 1);
    const i = clamp(Math.floor(x), 0, grid.length - 2);
    const y = clamp(d / this.step, 0, grid[0]!.length - 1);
    const k = clamp(Math.floor(y), 0, grid[0]!.length - 2);
    return between(between(grid[i]![k]!, grid[i]![k + 1]!, y - k), between(grid[i + 1]![k]!, grid[i + 1]![k + 1]!, y - k), x - i);
  }
  at(u: number, d: number): Point {
    const most = 0.6 / (this.lines.length - 1);
    return this.#mixed(this.lines, clamp(u, -most, 1 + most), d);
  }
  out(u: number, d: number): Point {
    return unit(this.#mixed(this.outs, clamp(u), d));
  }
}

/** Points this far apart along a path, and straight on from its end. */
function evenly(path: readonly Point[], step: number, count: number): Point[] {
  const out = [path[0]!];
  let left = step;
  for (let k = 1; k < path.length && out.length < count; k++) {
    let from = path[k - 1]!;
    let gap = length(plus(path[k]!, from, -1));
    while (gap >= left && out.length < count) {
      from = between(from, path[k]!, left / gap);
      out.push(from);
      gap -= left;
      left = step;
    }
    left -= gap;
  }
  const [a, b] = [path.at(-2)!, path.at(-1)!];
  const on = unit(plus(b, a, -1));
  while (out.length < count) out.push(plus(out.at(-1)!, on, step));
  return out;
}

// ---------- the head

/** A way out of the middle of the head: degrees around from the front, toward +X, and degrees down from the top. */
const toward = (around: number, down: number): Point => [sin(down * RAD) * sin(around * RAD), cos(down * RAD), sin(down * RAD) * cos(around * RAD)];

const [AROUND, DOWN, LOWEST] = [72, 32, 155];

/** The skull under a face: how far its surface is from its middle each way, without ears and nose. */
class Skull {
  readonly middle: Point;
  /** From the brow to the back. */
  readonly deep: number;
  readonly top: number;
  #far: Float64Array;
  constructor(shape: Shape, solids: Solids) {
    const { low, high } = shape.bounds;
    const [x, top] = [(low[0] + high[0]) / 2, high[1]];
    // The highest point of a head is over its middle, or nearly.
    const crown = shape.points.reduce((a, b) => (b[1] > a[1] ? b : a));
    let middle: Point = [x, top, crown[2]];
    let deep = (high[1] - low[1]) * 0.2;
    for (let k = 0; k < 24; k++) {
      const y = top - deep * 0.45;
      const at: Point = [x, y, middle[2]];
      const [front, back] = [solids.way(at, [0, 0, 1]), solids.way(at, [0, 0, -1])];
      if (front === undefined || back === undefined) throw new Error("hair: I find no head in this shape. Give it a closed one that looks to +Z, such as a ball or a blended head, with its crown at the top.");
      deep = front + back;
      middle = [x, y, at[2] + (front - back) / 2];
    }
    (this.deep = deep), (this.top = top);
    this.middle = [x, top - deep * 0.5, middle[2]];
    const far = new Float64Array(AROUND * DOWN);
    for (let i = 0; i < AROUND; i++)
      for (let k = 0; k < DOWN; k++) far[i * DOWN + k] = solids.way(this.middle, toward((i * 360) / AROUND, 0.01 + (k * LOWEST) / (DOWN - 1))) ?? deep / 2;
    // Whatever is narrower than this many degrees is an ear, and is shaved off: the least of all around, then the most of those.
    const pass = (pick: (...x: number[]) => number) => {
      const old = far.slice();
      for (let k = 0; k < DOWN; k++) {
        const reach = Math.min(Math.round(17 / Math.max(sin(((k * LOWEST) / (DOWN - 1)) * RAD), 0.3) / (360 / AROUND)), 10);
        for (let i = 0; i < AROUND; i++) far[i * DOWN + k] = pick(...Array.from({ length: reach * 2 + 1 }, (_, j) => old[((i + j - reach + AROUND) % AROUND) * DOWN + k]!));
      }
    };
    pass(Math.min), pass(Math.max);
    for (let times = 0; times < 2; times++) {
      const old = far.slice();
      for (let i = 0; i < AROUND; i++)
        for (let k = 0; k < DOWN; k++) {
          const o = (a: number, b: number) => old[((i + a + AROUND) % AROUND) * DOWN + clamp(k + b, 0, DOWN - 1)]!;
          far[i * DOWN + k] = (o(0, 0) * 4 + (o(1, 0) + o(-1, 0) + o(0, 1) + o(0, -1)) * 2 + o(1, 1) + o(1, -1) + o(-1, 1) + o(-1, -1)) / 16;
        }
    }
    this.#far = far;
  }
  far(way: Point): number {
    const [a, d] = angles(way);
    const x = (((a % 360) + 360) % 360) / (360 / AROUND);
    const y = clamp((d / LOWEST) * (DOWN - 1), 0, DOWN - 1);
    const [i, k] = [Math.floor(x) % AROUND, Math.min(Math.floor(y), DOWN - 2)];
    const at = (p: number, q: number) => this.#far[((i + p) % AROUND) * DOWN + k + q]!;
    const [s, t] = [x - Math.floor(x), y - k];
    return (at(0, 0) * (1 - s) + at(1, 0) * s) * (1 - t) + (at(0, 1) * (1 - s) + at(1, 1) * s) * t;
  }
  /** The place on it that way, so much above it. */
  on(way: Point, out = 0): Point {
    return plus(this.middle, way, this.far(way) + out);
  }
  /** How many degrees down from the top its surface is at the height `y`, this far around. */
  down(around: number, y: number): number {
    let [a, b] = [0, LOWEST];
    for (let k = 0; k < 30; k++) {
      const m = (a + b) / 2;
      if (this.on(toward(around, m))[1] > y) a = m;
      else b = m;
    }
    return (a + b) / 2;
  }
}
/** Degrees around and down of a way. */
const angles = (w: Point): [around: number, down: number] => [atan2(w[0], w[2]) / RAD, acos(clamp(w[1], -1, 1)) / RAD];
/** From one way to another along the shortest arc. */
function arc(a: Point, b: Point, t: number): Point {
  const wide = acos(clamp(dot(a, b), -1, 1));
  if (wide < 1e-6) return b;
  return unit(plus(plus([0, 0, 0], a, sin(wide * (1 - t))), b, sin(wide * t)));
}
/** A smooth value through pairs of [where, how much], in order. */
function through(x: number, stops: readonly (readonly [number, number])[]): number {
  if (x <= stops[0]![0]) return stops[0]![1];
  for (let k = 1; k < stops.length; k++) if (x <= stops[k]![0]) return stops[k - 1]![1] + (stops[k]![1] - stops[k - 1]![1]) * ease((x - stops[k - 1]![0]) / (stops[k]![0] - stops[k - 1]![0]));
  return stops.at(-1)![1];
}

// ---------- a head of hair

const OPTIONS = ["style", "over", "length", "bangs", "parting", "volume", "locks", "loose", "ragged", "color", "shine", "tie", "brow", "hairline", "nape", "triangles", "seed"];
const some = (x: number) => +x.toPrecision(3);

/** How locks are cut from a sheet. */
interface Cut {
  count: number;
  /** From which line to which. */
  from?: number;
  to?: number;
  /** Shifts them by this share of one lock. */
  shift?: number;
  /** How much wider than its place each is, so that it lies over the next. */
  lap: number;
  /** Where they begin, and end, in metres from the root of the sheet. */
  root?: (u: number, k: number) => number;
  end: (u: number, k: number) => number;
  thick: number;
  off: number;
  /** How far one edge is higher than the other: above 0 the one toward the last line. */
  tilt?: number;
  taper: number;
  ridges?: 1 | 2;
  dark?: number;
  /** How far the tip goes to the side, in lines from 0 to 1, by chance. */
  stray?: number;
  /** Where the band of light begins, in depths of the head from the root. */
  shine?: number;
  /** At most this wide, in metres. */
  widest?: number;
  /** How deep the root sinks in, in metres. */
  sink?: number;
  /** How far the end leaves the others, in metres. */
  away?: number;
  /** Made with fewer triangles, for what is mostly covered. */
  plain?: boolean;
  /** Begins thin, for one that comes out from between others. */
  slim?: boolean;
  /** One colour all along, so far from that of the root to that of the tip. */
  even?: number;
}

/**
 * A head of hair for a shape that looks to +Z: a cap that hugs its skull, and over it layers of solid locks that follow the skull and then fall, over
 * the shoulders if `over` names a body. `hair(head, { bangs: true, over: body })`.
 */
export function hair(skull: Shape, options: Hair = {}): Shape {
  if (!(skull instanceof Shape)) throw new Error("hair: say what it grows on first: hair(head, { style: \"bob\" }).");
  const odd = Object.keys(options).find((k) => !OPTIONS.includes(k));
  if (odd) throw new Error(`hair: there is no "${odd}". It has ${OPTIONS.slice(0, -1).join(", ")} and ${OPTIONS.at(-1)}.`);
  const one = (what: string, x: unknown, of: readonly unknown[]) => {
    if (!of.includes(x)) throw new Error(`hair: ${what} is ${JSON.stringify(x)}. It is ${of.map((o) => JSON.stringify(o)).join(", ")}.`);
  };
  const { style = "long" } = options;
  one("style", style, ["long", "bob", "short", "ponytail"]);
  const over = options.over === undefined ? [] : options.over instanceof Shape ? [options.over] : options.over;
  if (!Array.isArray(over) || !over.every((s) => s instanceof Shape)) throw new Error("hair: over takes the shapes it falls over, as in over: body, or over: [body, collar].");
  const solids = new Solids([skull.mesh, ...over.map((s) => s.mesh)]);
  if (!skull.mesh.corners.length) throw new Error("hair: the head has no faces. Give it a solid shape, such as ball(0.12).");
  const head = new Skull(skull, new Solids([skull.mesh]));
  const D = head.deep;
  const within = (what: string, x: number, low: number, high: number, why = "") => {
    if (!(typeof x === "number" && x >= low && x <= high)) throw new Error(`hair: ${what} is ${JSON.stringify(x)}. On this head, ${some(D)} m deep, it must be from ${some(low)} to ${some(high)}${why}.`);
    return x;
  };
  const { parting = style === "short" ? "left" : options.bangs ? "none" : "middle", ragged = 0.35, seed = 1 } = options;
  one("parting", parting, ["none", "left", "middle", "right"]);
  const fringe = options.bangs === true ? "straight" : options.bangs === undefined ? false : options.bangs;
  one("bangs", fringe, [false, true, "straight", "side", "curtain"]);
  within("ragged", ragged, 0, 1);
  const usual = { long: 2.9, bob: 1.62, short: 0.6, ponytail: 2.1 }[style] * D;
  const long = within("length", options.length ?? usual, style === "short" ? D * 0.2 : style === "ponytail" ? D * 0.4 : D * 1.1, D * 12, ' metres from the root to the tip. For hair above the ears, take style: "short"');
  const volume = within("volume", options.volume ?? D * { long: 0.11, bob: 0.12, short: 0.09, ponytail: 0.045 }[style], D * 0.02, D * 0.5, " metres off the skull");
  const count = options.locks ?? { long: 24, bob: 24, short: 22, ponytail: 20 }[style];
  if (!(Number.isInteger(count) && count >= 8 && count <= 80)) throw new Error(`hair: locks is ${JSON.stringify(count)}. It is how many lie around the head in the outer layer, a whole number from 8 to 80: 26 is as comics draw it.`);
  const { loose = { long: 7, bob: 5, short: 4, ponytail: 6 }[style] } = options;
  if (!(Number.isInteger(loose) && loose >= 0 && loose <= 60)) throw new Error(`hair: loose is ${JSON.stringify(loose)}. It is how many thin strands leave the mass, a whole number from 0 to 60.`);
  const brow = within("brow", options.brow ?? head.top - D * 0.5, head.top - D, head.top - D * 0.15, " metres high, y: this is where the head of this shape has its brows");
  const hairline = within("hairline", options.hairline ?? D * 0.3, D * 0.02, D * 0.6, " metres above the brows");
  const nape = within("nape", options.nape ?? D * 0.42, 0, D * 0.8, " metres below the brows");
  if (options.triangles !== undefined && !(options.triangles > 0)) throw new Error(`hair: triangles is ${JSON.stringify(options.triangles)}. It is the most it may have: 4000.`);
  const [root, tip] = pairOf(options.color ?? ["#4a2c1d", "#6f4429"]);
  const chance = random(seed);

  const strands: Strand[] = [];
  /** 1 for a parting on the left of the figure, -1 on its right. */
  const lean = parting === "left" ? 1 : parting === "right" ? -1 : 0;

  /** Where the hair ends, in degrees down from the top, this far around: over the brows, back at the temples, down before the ear, over it and down to the neck. */
  const line = (() => {
    const at = (a: number, y: number) => head.down(a, y);
    const [front, ear, low] = [brow + hairline, brow, brow - nape];
    const stops = ([[0, at(0, front)], [28, at(28, front - D * 0.005)], [48, at(48, front - hairline * 0.38)], [62, at(62, brow + D * 0.03)], [72, at(72, brow - D * 0.13)], [80, at(80, brow - D * 0.12)],
      [89, at(89, ear + D * 0.02)], [104, at(104, ear + D * 0.0)], [118, at(118, ear - D * 0.18)], [140, at(140, low)], [180, at(180, low)]] as const).map(([a, d]) => [a, d] as const);
    return (around: number) => through(Math.abs(((around + 540) % 360) - 180), stops);
  })();

  const heap = new Heap();
  heap.off = (p) => {
    const s = solids.beside(p, D * 0.02);
    return s.far < D * 0.006 ? plus(p, s.out, D * 0.006 - s.far) : p;
  };
  cap(heap);

  function cap(into: Heap) {
    const [sides, rows] = [36, 9];
    const rim = Array.from({ length: sides }, (_, i) => line((i * 360) / sides));
    const thick = Math.min(volume * 0.5, D * 0.03);
    const base = into.points.length;
    const places: Point[] = [head.on([0, 1, 0], thick)];
    for (let k = 1; k <= rows; k++)
      for (let i = 0; i < sides; i++) {
        const t = k / rows;
        // It thins out toward the hairline and goes into the skin there, so there is no step.
        places.push(head.on(toward((i * 360) / sides, rim[i]! * t), thick * (1 - ease((t - 0.8) / 0.2) * 1.7)));
      }
    // Its inner side is deep in the head, where nobody sees how coarse it is.
    for (let i = 0; i < sides; i++) places.push(head.on(toward((i * 360) / sides, rim[i]! * 0.93), -D * 0.05));
    const low = places.push(head.on([0, 1, 0], -D * 0.06)) - 1;
    into.points.push(...places);
    const tone = mix(root, "#0d0806", 0.22);
    const put = (f: number[]) => into.put(f.map((v) => v + base), f.map(() => tone));
    const at = (k: number, i: number) => 1 + (k - 1) * sides + (i % sides);
    for (let i = 0; i < sides; i++) {
      put([0, at(1, i), at(1, i + 1)]);
      for (let k = 1; k <= rows; k++) put([at(k, i), at(k + 1, i), at(k + 1, i + 1), at(k, i + 1)]);
      put([low, at(rows + 1, i + 1), at(rows + 1, i)]);
    }
  }

  const outside = (p: Point): Point => {
    const flat: Point = [p[0] - head.middle[0], Math.max(p[1] - head.middle[1], 0), p[2] - head.middle[2]];
    return length(flat) > 1e-9 ? unit(flat) : [0, 1, 0];
  };

  /** Lays locks side by side on a sheet. */
  function lay(sheet: Sheet, cut: Cut) {
    const { count: n, from = 0, to = 1, shift = 0, lap, thick, off, tilt = 0, taper, dark = 0, stray = 0, widest = Infinity, sink = D * 0.02, away = 0 } = cut;
    // Wide ones and narrow ones, never an even comb.
    const parts = Array.from({ length: n }, () => (chance() < 0.3 ? chance(0.5, 0.75) : chance(0.9, 1.35)));
    const all = parts.reduce((a, b) => a + b);
    let gone = 0;
    for (let k = 0; k < n; k++) {
      const place = ((to - from) * parts[k]!) / all;
      const u = from + gone + (0.5 + shift) * place;
      gone += place;
      const size = Math.sqrt(clamp(parts[k]!, 0.6, 1.2));
      const [begins, ends] = [cut.root?.(u, k) ?? 0, cut.end(u, k)];
      const span = ends - begins;
      const under = sink * chance(0.8, 1.5);
      if (!(span > D * 0.04)) continue;
      const [aside, lift, tone] = [chance(-stray, stray) * place, (k % 2) * thick * 0.28 + chance(0, thick * 0.12), chance(-1, 1)];
      const across = (d: number) => length(plus(sheet.at(u + place / 2, d), sheet.at(u - place / 2, d), -1)) * lap;
      const half = (d: number) => {
        // Where the lines run apart a lock doesn't grow with them.
        const real = across(d);
        return (place / 2) * lap * Math.min(1, widest / Math.max(real, 1e-9));
      };
      // Where lines run into each other, as along a hairline, there is no room for a lock of its own.
      if (Math.max(...Array.from({ length: 9 }, (_, i) => across(begins + (span * i) / 8))) < Math.min(D * 0.045, widest * 0.4)) continue;
      const wide = Array.from({ length: 25 }, (_, i) => half(begins + (span * i) / 24));
      const halfAt = (t: number) => { const x = t * 24, i = Math.min(Math.floor(x), 23); return wide[i]! + (wide[i + 1]! - wide[i]!) * (x - i); };
      // Lock to lock some are darker, and what lies under others is darker still.
      // Where many come together, as at the crown, each is as thin as it is narrow there.
      const deep = Array.from({ length: 25 }, (_, i) => Math.min(1, (across(begins + (span * i) / 24) * 0.2) / (thick * size)));
      const deepAt = (t: number) => { const x = t * 24, i = Math.min(Math.floor(x), 23); return deep[i]! + (deep[i + 1]! - deep[i]!) * (x - i); };
      const [rootTone, tipTone] = [root, tip].map((c) => mix(c, "#0d0806", dark + ease(tone * 0.5 + 0.5) * 0.3)) as [Mixed, Mixed];
      const line = (t: number) => u + aside * ease((t - 0.35) / 0.65);
      const reach = cut.slim ? span * 0.45 : Math.min(D * 0.16, span * 0.3);
      const slim = (t: number) => (cut.slim ? 0.3 + 0.7 * ease(t / 0.45) : 1);
      strands.push({
        long: span,
        ridges: cut.ridges ?? (chance() < 0.62 ? 2 : 1),
        at: (t, x) => sheet.at(line(t) + x * halfAt(t) * slim(t) * narrows(t, taper), begins + t * span),
        out: (t, x) => sheet.out(line(t) + x * halfAt(t) * slim(t) * narrows(t, taper) * 0.8, begins + t * span),
        thick: (t) => thick * size * deepAt(t) * (0.18 + 0.82 * ease((t * span) / reach)) * Math.sqrt(1 - clamp((t - 0.6) / 0.4) ** 2 * 0.92),
        plain: cut.plain ?? false,
        off: (t, x) => away * ease((t - 0.2) / 0.55) * (1 - 0.35 * ease((t - 0.75) / 0.25)) + (off * deepAt(t) + lift) * (0.4 + 0.6 * ease((t * span) / reach)) - under * (1 - ease((t * span) / (reach * 0.8))) + tilt * x * ease((t * span) / reach) * (1 - ease((t - 0.7) / 0.3)),
        tint: (t) => mix(rootTone, tipTone, cut.even ?? ease((begins + t * span) / Math.max(ends, D))),
        ...(options.shine && cut.shine !== undefined ? { shine: { from: clamp((D * (cut.shine + chance(-0.015, 0.015)) - begins) / span, 0.08, 0.7), to: clamp((D * (cut.shine + 0.13 + chance(-0.015, 0.03)) - begins) / span, 0.2, 0.86), color: options.shine } } : {}),
      });
    }
  }

  /** Lines that begin on the skull, follow it from one way to another and then fall. */
  const ground = D * 0.035;
  function fall(begin: Point, end: Point, far: number, how: { off: (t: number) => number; aim?: number; tuck: number; curl?: number; side: number; clear: number }): Point[] {
    const steps = 20;
    const path = Array.from({ length: steps + 1 }, (_, k) => {
      const t = k / steps;
      const p = head.on(arc(begin, end, t), how.off(t));
      const s = solids.beside(p, D);
      const need = Math.min(how.clear, how.clear * 3 * t);
      return s.far < need ? plus(p, s.out, need - s.far) : p;
    });
    const step = D * 0.05;
    let run = path.reduce((sum, p, k) => sum + (k ? length(plus(p, path[k - 1]!, -1)) : 0), 0);
    let p = path.at(-1)!;
    let way = unit(plus(p, path.at(-2)!, -1));
    const began = p[1];
    while (run < far) {
      const inward: Point = [head.middle[0] - p[0], 0, head.middle[2] - p[2]];
      const gone = began - p[1];
      const pull = how.tuck * (1 - ease(gone / (D * 1.3))) + (how.curl ?? 0) * ease((run - far + D * 0.5) / (D * 0.5));
      let want: Point = plus([0, -1, 0], inward, pull / Math.max(length(inward), D * 0.2));
      // Below the chin the lines spread evenly over the chest or the back, or they would lie in one heap.
      if (how.aim !== undefined) want = plus(want, [clamp((how.aim - p[0]) / (D * 0.35), -0.7, 0.7) * ease((gone - D * 0.25) / (D * 0.6)), 0, 0]);
      const s = solids.beside(p, D * 0.5);
      // Over a shoulder it goes to the front or to the back, and begins to before it is there.
      want = plus(want, [0, 0, how.side], Math.max(0, s.out[1]) * 1.6 * (1 - ease((s.far - how.clear) / (D * 0.38))));
      if (s.far < how.clear * 1.6) {
        const into = dot(want, s.out);
        if (into < 0) want = plus(want, s.out, -into);
      }
      way = unit(plus(way, unit(want), 0.5));
      p = plus(p, way, step);
      const now = solids.beside(p, D * 0.5);
      if (now.far < how.clear) p = plus(p, now.out, how.clear - now.far);
      run += Math.max(length(plus(p, path.at(-1)!, -1)), step * 0.25);
      path.push(p);
    }
    return path;
  }
  /** Evens lines out among each other and along themselves, and keeps them off what they fall over. */
  function combed(paths: Point[][], far: number, clear: number, times = 9): Point[][] {
    const steps = 48;
    let grid = paths.map((p) => evenly(p, far / steps, steps + 1));
    for (let n = 0; n < times; n++)
      grid = grid.map((l, i) => l.map((p, k) => {
        if (!k) return p;
        const [a, b] = [grid[Math.max(i - 1, 0)]![k]!, grid[Math.min(i + 1, grid.length - 1)]![k]!];
        const [c, d] = [l[k - 1]!, l[Math.min(k + 1, steps)]!];
        const edge = i === 0 || i === grid.length - 1;
        let q = plus(plus([0, 0, 0], p, 0.5), plus(c, k === steps ? plus(p, plus(p, c, -1)) : d), edge ? 0.25 : 0.125);
        if (!edge) q = plus(q, plus(a, b), 0.125);
        const s = solids.beside(q, D * 0.3);
        const need = Math.min(clear, (clear * k) / steps * 8);
        return s.far < need ? plus(q, s.out, need - s.far) : q;
      }));
    return grid;
  }

  const thick = D * 0.04;
  const clear = thick * 0.6 + ground * 0.9;
  /** Where the face ends and the long locks begin, in degrees around. */
  const FACE = 56;

  if (style === "long" || style === "bob") falling();
  if (style === "short") cropped();
  if (style === "ponytail") tied();
  if (fringe) bangs(fringe);

  /** Everything that falls from the parting, all around but for the face. */
  function falling() {
    const crown = -26;
    // The line the hair parts along, over the top from the forehead to the crown, in degrees from the top.
    const first = !lean && parting === "none" ? crown + 14 : fringe ? 26 : Math.min(line(lean * 24) - 3, 60);
    const part = (s: number, side: number): Point => {
      const along = (first + (crown - first) * s) * RAD;
      const over = (lean * 24 * (1 - ease((s - 0.45) / 0.55)) + side * 1.2) * RAD;
      return [cos(along) * sin(over), cos(along) * cos(over), sin(along)];
    };
    const far = long * 1.12;
    const off = (around: number) => {
      const flank = 1 - 0.32 * sin(around * RAD) ** 2;
      return (t: number) => volume * (parting === "none" ? 0.5 + 0.5 * ease(t / 0.25) : 0.32 + 0.68 * ease(t / 0.28)) * (1 + (flank - 1) * ease(t / 0.8));
    };
    for (const side of [1, -1]) {
      // The front ones fall before the shoulder, the others behind it.
      for (const [a, b, slide] of [[FACE, 84, 1], [84, 184, -1]] as const) {
        const lines = Math.round((b - a) / 4) + 1;
        const paths = Array.from({ length: lines }, (_, i) => {
          const around = a + ((b - a) * i) / (lines - 1);
          const s = ease((around - FACE) / (130 - FACE));
          const aim = slide > 0 ? D * (0.3 + (0.26 * (around - a)) / (b - a)) : (D * 0.62 * (180 - around)) / (180 - a);
          return fall(part(s, side), toward(side * around, 90), far, { ...(style === "long" && { aim: head.middle[0] + side * aim }), off: off(around), tuck: style === "bob" ? 0.12 : 0.16, curl: style === "bob" ? 0.75 : 0, side: slide, clear });
        });
        const sheet = new Sheet(combed(paths, far, clear), far, outside);
        // All end at one height, however far they came.
        const bottom = head.top - (long - D * 0.42);
        const hem = (u: number) => {
          for (let d = D; d < far; d += sheet.step) if (sheet.at(u, d)[1] < bottom) return d;
          return far * 0.97;
        };
        const share = Math.max(2, Math.round((count * (b - a)) / (360 - 2 * FACE)));
        const wild = (much: number) => 1 - chance(0, ragged * much);
        const inner = Math.max(2, Math.round(share * 0.62));
        lay(sheet, { count: inner, lap: 1.75, end: (u) => hem(u) * wild(0.12), thick: thick * 0.8, off: -thick * 0.95, taper: 0.78, dark: 0.3, plain: true, tilt: -side * thick * 0.1, widest: D * 0.5 });
        lay(sheet, { count: share, lap: 1.36, end: (u) => hem(u) * wild(0.42), thick, off: thick * 0.25, taper: 0.6, tilt: -thick * 0.24, stray: 0.5 + ragged, shine: 0.48, widest: D * 0.36 });
        // A few short ones on top break up the row.
        const extra = Math.max(1, Math.round(share * 0.3));
        lay(sheet, { count: extra, shift: chance(-0.3, 0.3), lap: 0.6, end: (u) => hem(u) * chance(0.6, 0.88), thick: thick * 0.75, off: thick * 1.05, taper: 0.45, stray: 0.1, shine: 0.48, widest: D * 0.2 });
        // Loose ones come out of the mass below the crown, and never where hair turns over the shoulder.
        const free = Math.round((loose * (b - a)) / 128 / 2 + (side > 0 ? 0.25 : -0.25));
        const [begin, leave] = [D * chance(0.15, 0.4), Math.min(D * chance(0.11, 0.17), long * 0.05)];
        if (free > 0) lay(sheet, { count: free, from: slide > 0 ? 0 : 0.3, to: slide > 0 ? 0.7 : 1, shift: chance(-0.2, 0.2), lap: 1, root: () => begin, end: (u) => hem(u) * chance(0.55, 0.9), thick: thick * 0.55, off: thick * 0.7, sink: thick, taper: 0.25, stray: 0.3, away: leave, widest: D * 0.085, ridges: 1, slim: true });
      }
    }
  }

  /** Lines from the hairline or the parting over the skull, pushed off the ears. */
  function above(begin: Point, end: Point, off: (t: number) => number, past = 0): Point[] {
    return Array.from({ length: 29 }, (_, k) => {
      const t = (k / 28) * (1 + past);
      const p = head.on(arc(begin, end, t), off(t));
      const s = solids.beside(p, D);
      const need = Math.min(clear * 0.8, clear * 4 * Math.min(t, 1));
      return s.far < need ? plus(p, s.out, need - s.far) : p;
    });
  }

  /** Short locks in rows, each row over the roots of the next, from the parting or the crown down to the hairline. */
  function cropped() {
    const crown = -24;
    const parted = parting !== "none";
    const first = parted ? line(lean * 24) - 3 : crown + 6;
    // From a parting the first lines run along the hairline to the temple. Without one some go to the forehead, too.
    const start = parted ? 46 : 0;
    for (const side of [1, -1]) {
      const lines = 33;
      const paths = Array.from({ length: lines }, (_, i) => {
        const around = start + ((184 - start) * i) / (lines - 1);
        const s = ease((around - start) / (parted ? 84 : 110));
        const along = (first + (crown - first) * s) * RAD;
        const lie = (lean * 24 * (1 - ease((s - 0.45) / 0.55)) + side * 1.2) * RAD;
        const begin: Point = [cos(along) * sin(lie), cos(along) * cos(lie), sin(along)];
        // At the front it rises before it goes over.
        const front = 1 - ease((around - 30) / 60);
        return above(begin, toward(side * around, line(side * around)), (t) => volume * (1 + 0.5 * front) * through(t, [[0, parted ? 0.3 : 0.6], [0.3, 1], [0.7, 0.7], [1, 0.3], [1.3, 0.3]]), 0.16);
      });
      const reach = (p: Point[]) => p.reduce((sum, q, k) => sum + (k ? length(plus(q, p[k - 1]!, -1)) : 0), 0);
      const lengths = paths.map((p) => reach(p) / 1.16);
      const far = Math.max(...lengths) * 1.16;
      const sheet = new Sheet(paths, far, outside);
      const all = (u: number) => { const x = clamp(u) * (lines - 1), i = Math.min(Math.floor(x), lines - 2); return lengths[i]! + (lengths[i + 1]! - lengths[i]!) * (x - i); };
      lay(sheet, { count: Math.round(count * 0.45), lap: 1.8, end: (u) => all(u) - D * 0.02, thick: thick * 0.6, off: -thick * 0.6, taper: 0.85, dark: 0.25, plain: true });
      const step = long * 0.55;
      const rows = Math.max(1, Math.ceil((Math.max(...lengths) - long * 0.75) / step) + 1);
      for (let row = rows - 1; row >= 0; row--) {
        const begins = row * step;
        // Near the parting few locks have room, and further down more.
        const many = Math.max(4, Math.round((count / 2) * (0.8 + 0.3 * Math.min(1, row / 2))));
        lay(sheet, {
          count: many, shift: (row % 2) * 0.4 - 0.2, lap: 1.55, root: (u) => (row ? Math.min(begins, all(u) - long * 0.45) : 0) + (row ? chance(-0.12, 0.12) * step : 0),
          end: (u) => Math.min(begins + long * (1 + chance(-0.35, 0.25) * ragged), all(u) + D * (0.01 + chance(0, 0.08) * ragged)),
          thick: thick * 0.9, off: thick * 0.1, taper: 0.4, tilt: thick * 0.2 * side, stray: 0.2 + 0.5 * ragged, ...(row === 0 && { shine: 0.24 }), widest: D * 0.2, sink: thick * 0.9,
        });
      }
      const free = Math.round(loose / 2);
      if (free) lay(sheet, { count: free, from: 0.3, to: 0.9, lap: 1, root: () => D * 0.2, end: (u) => Math.min(D * 0.2 + long * 1.25, all(u)), thick: thick * 0.55, off: thick * 0.8, sink: thick, taper: 0.25, stray: 0.4, away: D * 0.05, widest: D * 0.085, ridges: 1, slim: true });
    }
  }

  /** All of it combed back to one place, and the tail that falls from there. */
  function tied() {
    const knot = toward(180, 66);
    const at = head.on(knot, volume * 1.1);
    const neck = D * 0.085;
    const paths = Array.from({ length: 73 }, (_, i) => {
      const around = i * 5;
      const begin = toward(around, line(around) - 1.5);
      // They end around the knot, not in one point.
      const last = unit(plus(knot, plus(arc(knot, begin, 0.02), knot, -1), 0.05 / Math.max(length(plus(arc(knot, begin, 0.02), knot, -1)), 1e-6)));
      return above(begin, last, (t) => volume * through(t, [[0, 0.1], [0.3, 0.9], [0.7, 1], [1, 1.1]]));
    });
    const reach = (p: Point[]) => p.reduce((sum, q, k) => sum + (k ? length(plus(q, p[k - 1]!, -1)) : 0), 0);
    const lengths = paths.map(reach);
    const back = new Sheet(paths, Math.max(...lengths), outside);
    const all = (u: number) => { const x = clamp(u) * 72, i = Math.min(Math.floor(x), 71); return lengths[i]! + (lengths[i + 1]! - lengths[i]!) * (x - i); };
    lay(back, { count: Math.round(count * 0.6), lap: 1.7, end: all, thick: thick * 0.6, off: -thick * 0.5, taper: 0.93, dark: 0.3, plain: true, even: 0.4 });
    lay(back, { count, even: 0.4, lap: 1.3, end: all, thick: thick * 0.8, off: thick * 0.15, taper: 0.93, tilt: thick * 0.15, shine: 0.45 });

    // The tail springs up a little, turns over and falls.
    const course: Point[] = [plus(at, knot, -D * 0.04)];
    let way = unit(plus(knot, [0, 1, 0], 0.25));
    const [steps, wide] = [56, D * 0.25];
    const step = (long * 1.06) / steps;
    const girth = (t: number) => through(t, [[0, neck], [0.05, neck], [0.26, wide], [0.6, wide * 0.86], [1, wide * 0.42]]);
    for (let k = 0; k < steps; k++) {
      let p = plus(course.at(-1)!, way, step);
      const room = girth(k / steps) * 0.8 + clear;
      const s = solids.beside(p, D);
      if (k * step > D * 0.3 && s.far < room) p = plus(p, s.out, Math.min(room - s.far, step * 0.8));
      way = unit(plus(unit(plus(p, course.at(-1)!, -1)), [0, -1, 0], (step / D) * 3.4));
      course.push(p);
    }
    let across: Point = [1, 0, 0];
    const frames = course.map((p, k) => {
      const down = unit(plus(course[Math.min(k + 1, steps)]!, course[Math.max(k - 1, 0)]!, -1));
      across = unit(plus(across, down, -dot(across, down)));
      return { p, x: across, y: cross(down, across) };
    });
    const tail = new Sheet(Array.from({ length: 25 }, (_, i) => frames.map(({ p, x, y }, k) => {
      const r = girth(k / steps);
      return plus(plus(p, x, r * cos(i * 15 * RAD)), y, r * 0.8 * sin(i * 15 * RAD));
    })), long * 1.1, (p) => {
      const near = course.reduce((a, b) => (length(plus(p, b, -1)) < length(plus(p, a, -1)) ? b : a));
      return unit(plus(p, near, -1));
    });
    const many = Math.max(6, Math.round(count * 0.5));
    const wild = (much: number) => long * (1 - chance(0, ragged * much));
    lay(tail, { count: Math.round(many * 0.6), lap: 1.9, end: () => wild(0.15), thick: thick * 0.8, off: -thick * 0.9, taper: 0.7, dark: 0.3, plain: true, sink: 0 });
    lay(tail, { count: many, lap: 1.4, end: () => wild(0.55), thick, off: thick * 0.2, taper: 0.5, tilt: thick * 0.2, stray: 0.5, sink: 0 });
    lay(tail, { count: Math.max(2, Math.round(many * 0.35)), lap: 0.6, end: () => wild(1) * 0.8, thick: thick * 0.75, off: thick, taper: 0.4, stray: 0.2, sink: 0 });
    if (loose) lay(tail, { count: Math.ceil(loose / 2), lap: 0.6, root: () => long * 0.2, end: () => long * chance(0.6, 0.95), thick: thick * 0.55, off: thick * 0.7, sink: thick, taper: 0.25, stray: 0.4, away: D * 0.12, widest: D * 0.085, ridges: 1, slim: true });
    // Strands that got away before the ears.
    if (loose) for (const side of [1, -1]) {
      const paths = [0, 1, 2].map((i) => fall(toward(side * (60 + i * 6), line(60 + i * 6) - 14), toward(side * (62 + i * 6), line(62 + i * 6)), D * 1.1, { off: (t) => volume * (0.1 + 0.6 * t), tuck: 0.1, side: 1, clear: clear * 0.7 }));
      lay(new Sheet(paths, D * 1.1, outside), { count: 1, lap: 0.9, end: () => D * chance(0.75, 1), thick: thick * 0.7, off: thick * 0.2, taper: 0.3, sink: thick, widest: D * 0.1, ridges: 1, slim: true });
    }

    // The band.
    const base = heap.points.length;
    const [rings, sides] = [14, 6];
    const { p, x, y } = frames[Math.round((D * 0.05) / step)]!;
    const down = cross(x, y);
    const [r, h] = [neck + thick * 0.75, D * 0.035];
    for (let i = 0; i < rings; i++)
      for (let k = 0; k < sides; k++) {
        const [a, b] = [(i * 2 * Math.PI) / rings, (k * 2 * Math.PI) / sides];
        const o = r + h * 0.8 * cos(b);
        heap.points.push(plus(plus(plus(p, x, o * cos(a)), y, o * 0.85 * sin(a)), down, h * sin(b)));
      }
    const tone = options.tie ?? mix(root, "#0d0806", 0.6);
    for (let i = 0; i < rings; i++)
      for (let k = 0; k < sides; k++) {
        const [a, b] = [(i + 1) % rings, (k + 1) % sides];
        heap.put([base + i * sides + k, base + a * sides + k, base + a * sides + b, base + i * sides + b], [tone, tone, tone, tone]);
      }
  }

  /** A fringe over the forehead: straight, swept to one side, or open in the middle. */
  function bangs(kind: "straight" | "side" | "curtain" | true) {
    // Each group: where it begins, where it ends, and how far above the brows.
    const wide = FACE + 4;
    type Group = { start: (v: number) => Point; around: (v: number) => number; lift: (v: number) => number; many: number };
    const near = (a: number) => toward(a, Math.max(line(a) - 26, 8));
    const groups: Group[] = kind === "curtain"
      ? [1, -1].map((side) => ({ start: (v) => near(lean * 24 + side * (2 + 6 * v)), around: (v) => side * (24 + (wide - 18) * v), lift: (v) => D * (0.06 - 0.3 * v * v), many: 0.55 }))
      : kind === "side"
        ? [{ start: (v) => near((lean || 1) * (24 - 10 * v)), around: (v) => (lean || 1) * (wide * 0.8 - wide * 1.85 * v), lift: (v) => D * (0.07 - 0.12 * v), many: 1 }]
        : [{
            // Without a parting it comes over the top from the crown, as the rest does.
            start: (v) => (parting === "none" ? unit([sin((v * 2 - 1) * 0.08), cos(-24 * RAD), sin(-24 * RAD)]) : toward((v * 2 - 1) * 40, 24)),
            around: (v) => (v * 2 - 1) * wide, lift: () => D * 0.025, many: 1,
          }];
    for (const group of groups) fan(group.start, group.around, group.lift, group.many, kind === "straight" || kind === true);
  }
  function fan(start: (v: number) => Point, around: (v: number) => number, lift: (v: number) => number, many: number, blunt: boolean) {
    const paths = Array.from({ length: 25 }, (_, i) => {
      const v = i / 24;
      const end = toward(around(v), head.down(around(v), brow + lift(v) - D * 0.015));
      const high = volume * 0.92;
      return Array.from({ length: 25 }, (_, k) => {
        const t = k / 24;
        const p = head.on(arc(start(v), end, t * 1.1), high * through(t, [[0, parting === "none" ? 0.5 : 0.25], [0.28, 1], [0.6, 0.95], [1, 0.42], [1.1, 0.4]]));
        const s = solids.beside(p, D);
        const need = Math.min(clear, clear * 4 * t);
        return s.far < need ? plus(p, s.out, need - s.far) : p;
      });
    });
    const reach = Math.max(...paths.map((p) => p.reduce((sum, q, k) => sum + (k ? length(plus(q, p[k - 1]!, -1)) : 0), 0)));
    const sheet = new Sheet(paths, reach, outside);
    const down = (u: number) => {
      const y = brow + lift(clamp(u));
      for (let d = D * 0.2; d < reach; d += sheet.step) if (sheet.at(u, d)[1] < y) return d;
      return reach * 0.97;
    };
    const uneven = () => chance(-1, 1) * (0.02 + 0.09 * ragged) * D;
    lay(sheet, { count: Math.round(6 * many), lap: 1.7, end: (u) => down(u) - D * 0.03 + uneven(), thick: thick * 0.7, off: -thick * 0.7, taper: 0.82, dark: 0.25, plain: true });
    lay(sheet, { count: Math.round(11 * many), lap: 1.35, end: (u) => down(u) + D * 0.02 + uneven(), thick: thick * 0.85, off: thick * 0.3, taper: blunt ? 0.6 : 0.45, tilt: thick * 0.2, stray: 0.5, shine: blunt && parting === "none" ? 0.72 : 0.3 });
    const free = Math.round(loose * 0.3 * many);
    if (free) lay(sheet, { count: free, shift: chance(-0.25, 0.25), lap: 1, end: (u) => down(u) + D * chance(0.06, 0.13), thick: thick * 0.45, off: thick * 0.9, root: () => D * 0.2, sink: thick, taper: 0.3, stray: 0.3, away: D * 0.035, widest: D * 0.07, ridges: 1, slim: true });
  }

  // Locks are made as fine as the triangles allow.
  const capped = { points: heap.points.length, faces: heap.faces.length, tones: heap.tones.length };
  const most = options.triangles ?? 12000;
  const bare = () => ((heap.points.length = capped.points), (heap.faces.length = capped.faces), (heap.tones.length = capped.tones));
  // A lock squeezed flat between its neighbours is folded, and nobody misses it.
  const full = strands.filter((s) => { bare(); return heap.add(s, FINE[2]!) > s.long * D * D * 2.5e-4; });
  strands.splice(0, strands.length, ...full);
  const below = join(skull, ...over);
  let least = Infinity;
  for (const fine of FINE) {
    bare();
    for (const s of strands) heap.add(s, fine);
    least = heap.faces.reduce((sum, f) => sum + f.length - 2, 0);
    if (least <= most) return clean(fine).pivot(...head.middle);
  }
  /** All locks. Where two of them would lie in one plane, one moves out by a little more than a game can tell apart. */
  function clean(fine: Fine): Shape {
    // Finer or coarser, one more may turn over.
    strands.splice(0, strands.length, ...strands.filter((s) => { bare(); return heap.add(s, fine) > 0; }));
    const [vs, fs]: [number[], number[]] = [[], []];
    for (let times = 0; ; times++) {
      bare();
      (vs.length = 0), (fs.length = 0), vs.push(capped.points), fs.push(capped.faces);
      for (const s of strands) {
        const [v, f] = [heap.points.length, heap.faces.length];
        heap.add(s, fine), vs.push(heap.points.length - v), fs.push(heap.faces.length - f);
      }
      const made = heap.shape();
      if (times === 12) return made;
      // What it lies on counts too, as the last piece. The cap and the head stay where they are.
      const last = vs.length;
      const pairs = touching(join(made, below).mesh, [...vs, below.mesh.co.length / 3], [...fs, below.mesh.starts.length - 1]);
      const moved = new Set(pairs.map(([a, b]) => (Math.max(a, b) === last ? Math.min(a, b) : Math.max(a, b))).filter((k) => k > 0));
      if (!moved.size) return made;
      for (const k of moved) {
        const { off } = strands[k - 1]!;
        strands[k - 1]!.off = (t, x) => off(t, x) + D * (0.006 + 0.002 * times);
      }
    }
  }
  throw new Error(`hair: ${strands.length} locks can't be made of fewer than ${least} triangles, and triangles is ${most}. Give it fewer with locks: ${Math.max(8, Math.floor(count * 0.7))}.`);
}

/** A single lock along a few points, from its root to its tip: a stray strand, or a style of your own. */
export function lock(points: readonly Point[], options: Lock = {}): Shape {
  const odd = Object.keys(options).find((k) => !["wide", "thick", "up", "ridges", "taper", "color"].includes(k));
  if (odd) throw new Error(`lock: there is no "${odd}". It has wide, thick, up, ridges, taper and color.`);
  if (!Array.isArray(points) || points.length < 2 || !points.every((p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite))) throw new Error("lock: it takes two or more points from the root to the tip, as [x, y, z]: lock([[0, 1.7, 0.1], [0, 1.6, 0.13]], { wide: 0.03 }).");
  const path = points.length > 2 ? curve(points, 10) : [points[0]!, points[1]!];
  const far = path.reduce((sum, p, k) => sum + (k ? length(plus(p, path[k - 1]!, -1)) : 0), 0);
  if (!(far > 0)) throw new Error("lock: all its points are in one place. Lead them from the root to the tip.");
  const { wide = far * 0.2, thick = wide * 0.24, up, ridges = 2, taper = 0.55, color = ["#4a2c1d", "#6f4429"] } = options;
  for (const [what, x] of [["wide", wide], ["thick", thick]] as const) if (!(typeof x === "number" && x > 0 && x < Infinity)) throw new Error(`lock: ${what} is ${JSON.stringify(x)}. It must be above 0, in metres.`);
  if (![0, 1, 2].includes(ridges)) throw new Error(`lock: ridges is ${JSON.stringify(ridges)}. It is 0, 1 or 2.`);
  if (!(typeof taper === "number" && taper >= 0 && taper <= 0.95)) throw new Error(`lock: taper is ${JSON.stringify(taper)}. It says where along the lock its end begins to narrow, from 0 to 0.95.`);
  if (up !== undefined && !(up instanceof Shape) && !(Array.isArray(up) && up.length === 3 && up.every(Number.isFinite) && length(up as unknown as Point) > 0)) throw new Error(`lock: up is ${JSON.stringify(up)}. Give the way its flat side looks, as [x, y, z], or the shape it lies on.`);
  const steps = 48;
  const line = evenly(path, far / steps, steps + 1);
  const solids = up instanceof Shape ? new Solids([up.mesh]) : undefined;
  // Without a word it lies as it would on a head around the Y axis: its back up at the top and out at the sides.
  let last: Point = [0, 0, 1];
  const outs = line.map((p, k): Point => {
    const down = unit(plus(line[Math.min(k + 1, steps)]!, line[Math.max(k - 1, 0)]!, -1));
    const guess = solids ? solids.beside(p).out : up ? unit(up as Point) : k ? last : Math.abs(down[1]) < 0.8 ? ([0, 1, 0] as Point) : ([0, 0, 1] as Point);
    const flat = plus(guess, down, -dot(guess, down));
    const across = length(flat) > 0.05 ? flat : plus(last, down, -dot(last, down));
    if (!(length(across) > 1e-9)) throw new Error("lock: up points along the lock. Give it a direction across the lock or leave it out.");
    return (last = unit(across));
  });
  const get = (list: Point[], t: number) => { const x = clamp(t) * steps, k = Math.min(Math.floor(x), steps - 1); return between(list[k]!, list[k + 1]!, x - k); };
  const [root, tip] = pairOf(color);
  const heap = new Heap();
  heap.add({
    long: far, ridges,
    at: (t, x) => {
      const down = plus(get(line, Math.min(t + 0.02, 1)), get(line, Math.max(t - 0.02, 0)), -1);
      return plus(get(line, t), unit(cross(down, get(outs, t))), (x * wide * narrows(t, taper)) / 2);
    },
    out: (t) => unit(get(outs, t)),
    thick: (t) => thick * (0.45 + 0.55 * ease(t / 0.2)) * Math.sqrt(1 - clamp((t - 0.6) / 0.4) ** 2 * 0.92),
    off: () => 0,
    tint: (t) => mix(root, tip, ease(t)),
  }, FINE[0]!);
  return heap.shape();
}
