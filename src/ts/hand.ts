import { maths } from "./kernel.ts";
import type { Bone } from "./motion.ts";
import { carried, handed, mesh, type Point, type Shape } from "./shape.ts";
import { cross, dot, length, plus, unit } from "./spin.ts";

const [sin, cos, acos, atan2] = [maths("sin"), maths("cos"), maths("acos"), maths("atan2")];
const RAD = Math.PI / 180;

/** What the fingers do: `open`, `relaxed`, a `fist`, `point`, or closed around a staff or a handle of that radius, in metres. */
export type Grip = "open" | "relaxed" | "fist" | "point" | { hold: number };
export interface HandOptions {
  /** `left`, unless a bone says otherwise. */
  side?: "left" | "right";
  pose?: Grip;
  /** 3, or 4 for a person who isn't a cartoon. The thumb is one more. */
  fingers?: 3 | 4;
  /** How thick the fingers and the palm are: 1 as they come, 0.8 for thin old hands, 1.2 for a dwarf. */
  thick?: number;
  /** On a bone: from the wrist to the longest fingertip, in metres. The bone's own length, unless you say otherwise. */
  size?: number;
}

/** A hand as it is now, wherever its shape went. */
export interface Hand {
  side: "left" | "right";
  /** The way its palm faces. */
  palm: Point;
  /** From the wrist to the fingertips, as if the fingers were straight. */
  fingers: Point;
  /** The side its thumb is on, square to both. */
  thumb: Point;
  /** Where it goes on. */
  wrist: Point;
  /** From the wrist to the longest fingertip, if the fingers were straight, in metres. */
  size: number;
  /** What it closes around: the middle of the staff, the way it runs, and its radius. */
  hold?: { at: Point; axis: Point; radius: number };
}

// A hand is made as a cage of four-sided forms, one skin from the wrist to the fingertips, and then smoothed. It is a left one of size 1, with its
// wrist at the origin, its fingers to +X, its palm down and its thumb to +Z.

/** Along the arm: inside the sleeve, past the thumb, the knuckles. */
const [SLEEVE, HEEL, KNUCKLES] = [-0.08, 0.27, 0.47];
/** The middle of the root of the thumb. */
const ROOT = 0.13;
/** For 3 and for 4 fingers, from the thumb's side: how long each is, and how far its knuckle lies ahead of the others. */
const LONG = { 3: [0.55, 0.6, 0.49], 4: [0.54, 0.6, 0.56, 0.44] } as const;
const AHEAD = { 3: [0, 0.03, -0.02], 4: [0, 0.03, 0.01, -0.04] } as const;
/** The parts of a finger, from the knuckle. */
const PARTS = [0.4, 0.33, 0.27] as const;
/** How far the middle finger reaches, made with these numbers. */
const REACH = 1.084;
/** Half the width of the palm, half its height, and half the height of a finger at its knuckle and at its tip. */
const [WIDE, DEEP, FINGER, TIP] = [0.31, 0.125, 0.115, 0.085];

/** Degrees that each joint of each finger bends toward the palm, and that each finger points aside, toward the thumb. */
interface Bends { curl: readonly (readonly [number, number, number])[]; aside: readonly number[]; thumb: readonly [Point, Point, Point] }

/** Where the staff is that a hand holds, and how the fingers go around it. */
function around(r: number, n: 3 | 4): Bends & { at: Point } {
  // The line through the middle of the fingers stays this far from the middle of the staff. Each part of a finger touches it halfway.
  const far = r + FINGER * 0.86;
  const first = (LONG[n][1] * PARTS[0]) / 2;
  const at: Point = [KNUCKLES - first, -far, 0];
  const curl = LONG[n].map((long, k): [number, number, number] => {
    let past = KNUCKLES + AHEAD[n][k]! - at[0];
    return PARTS.map((part) => {
      const bend = (2 * atan2(Math.max(past, 0), far)) / RAD;
      past = Math.max(long * part - past, 0);
      return Math.min(bend, 100);
    }) as [number, number, number];
  });
  // The thumb goes around it the other way, beside the first finger.
  const wide = r + 0.09;
  const start = ROOT + 0.08;
  const from = start < at[0] - wide ? Math.PI : Math.PI - acos(Math.min((at[0] - start) / wide, 1));
  const turn = (k: number): Point => {
    const a = Math.min(from + (0.17 * k + 0.03) / wide, from + 1.3 * k + 0.2);
    return [at[0] + wide * cos(a), at[1] + wide * sin(a), WIDE + 0.05 + 0.02 * Math.min(k, 2)];
  };
  return { curl, aside: LONG[n].map(() => 0), thumb: [turn(0.7), turn(1.55), turn(2.3)], at };
}

function bendsOf(pose: Exclude<Grip, { hold: number }>, n: 3 | 4): Bends {
  const each = <T>(f: (k: number) => T) => LONG[n].map((_, k) => f(k));
  const fan = (much: number) => each((k) => much * (1 - (2 * k) / (n - 1)));
  if (pose === "open") return { curl: each(() => [2, 4, 3]), aside: fan(11), thumb: [[0.28, -0.01, 0.42], [0.38, -0.02, 0.55], [0.47, -0.02, 0.64]] };
  if (pose === "relaxed") return { curl: each((k) => [14 + 7 * k, 22 + 5 * k, 14 + 3 * k]), aside: fan(4), thumb: [[0.29, -0.05, 0.39], [0.41, -0.1, 0.47], [0.52, -0.14, 0.5]] };
  const shut: [number, number, number] = [82, 104, 78];
  return { curl: each((k) => (pose === "point" && !k ? [0, 5, 4] : shut)), aside: each(() => 0), thumb: [[0.29, -0.15, 0.32], [0.4, -0.31, 0.24], [0.44, -0.37, 0.03]] };
}

/** How far a ring's inner side may lie from the middle of a finger where it bends: any more, and it would pass the ring beside it. */
const inner = (high: number, lean: number, long: number) => Math.min(high, (long * 0.42) / Math.max(sin(lean), 1e-9));

function cage(bends: Bends, n: 3 | 4, thick: number): Shape {
  const points: Point[] = [];
  const faces: number[][] = [];
  const put = (p: Point) => points.push(p) - 1;
  // Lines along the palm, from the thumb's side to the other.
  const lines = Array.from({ length: n + 1 }, (_, j) => 1 - (2 * j) / n);
  const between = (list: readonly number[], j: number) => ((list[Math.max(j - 1, 0)]! + list[Math.min(j, n - 1)]!) / 2);
  const stations: [x: number, wide: number, deep: number][] = [[SLEEVE, 0.165, 0.115], [HEEL, 0.27, DEEP], [KNUCKLES, WIDE, FINGER * 1.08]];
  const rows = stations.map(([x, wide, deep], i) =>
    lines.map((side, j) => {
      const last = i === stations.length - 1;
      // The knuckles lean halfway into the bend of the fingers.
      const lean = last ? (between(bends.curl.map((c) => c[0]), j) * RAD) / 2 : 0;
      const ahead = last ? between(AHEAD[n], j) : 0;
      const high = deep * thick * (1 - 0.12 * side * side);
      const [s, c] = [sin(lean) * high, cos(lean) * high];
      // The palm is a little hollow, and its back a little round.
      const [z, arch] = [side * wide, i ? 0.02 * (1 - side * side) : 0];
      const low = inner(high, lean, KNUCKLES - HEEL) / high;
      return [put([x + ahead + s, c + arch, z]), put([x + ahead - s * low, arch - c * low, z])] as const;
    }),
  );
  const grow = (from: number[], rings: Point[][]) => {
    let ring = from;
    for (const next of rings) {
      const to = next.map(put);
      ring.forEach((a, i) => faces.push([a, ring[(i + 1) % 4]!, to[(i + 1) % 4]!, to[i]!]));
      ring = to;
    }
    faces.push(ring);
  };

  for (let i = 0; i + 1 < rows.length; i++) {
    const [a, b] = [rows[i]!, rows[i + 1]!];
    for (let j = 0; j < n; j++) {
      faces.push([a[j]![0], b[j]![0], b[j + 1]![0], a[j + 1]![0]]);
      faces.push([a[j + 1]![1], b[j + 1]![1], b[j]![1], a[j]![1]]);
    }
    if (i) faces.push([a[0]![1], b[0]![1], b[0]![0], a[0]![0]]);
    faces.push([a[n]![0], b[n]![0], b[n]![1], a[n]![1]]);
  }
  for (let j = 0; j < n; j++) faces.push([rows[0]![j]![0], rows[0]![j + 1]![0], rows[0]![j + 1]![1], rows[0]![j]![1]]);

  const knuckles = rows[rows.length - 1]!;
  const wide = WIDE / n;
  for (let j = 0; j < n; j++) {
    const aside = bends.aside[j]! * RAD;
    let at: Point = [KNUCKLES + AHEAD[n][j]!, 0.01, WIDE * ((lines[j]! + lines[j + 1]!) / 2)];
    let bend = 0;
    const rings = PARTS.map((part, k) => {
      bend += bends.curl[j]![k]! * RAD;
      const flat = cos(bend);
      at = plus(at, [flat * cos(aside), -sin(bend), flat * sin(aside)], LONG[n][j]! * part);
      // At a joint the ring stands halfway between the parts beside it.
      const half = k < 2 ? (bends.curl[j]![k + 1]! * RAD) / 2 : 0;
      const share = (k + 1) / 3;
      const high = ((FINGER + (TIP - FINGER) * share) * thick) / Math.max(cos(half), 0.75);
      const low = -inner(high, half, LONG[n][j]! * Math.min(part, PARTS[k + 1] ?? part)) / high;
      const up: Point = [sin(bend + half) * cos(aside) * high, cos(bend + half) * high, sin(bend + half) * sin(aside) * high];
      const across: Point = [-sin(aside), 0, cos(aside)];
      const w = wide * (1.02 - 0.24 * share) * Math.min(thick, 1.08);
      return [plus(plus(at, up), across, w), plus(plus(at, up, low), across, w), plus(plus(at, up, low), across, -w), plus(plus(at, up), across, -w)];
    });
    grow([knuckles[j]![0], knuckles[j]![1], knuckles[j + 1]![1], knuckles[j + 1]![0]], rings);
  }

  // The thumb comes out of the side of the palm. Its rings turn along with it, by no more than it bends.
  const [low, high] = [rows[0]![0]!, rows[1]![0]!];
  const stops: Point[] = [[ROOT, 0, 0.22], ...bends.thumb];
  let [way, broad]: [Point, Point] = [[0, 0, 1], [1, 0, 0]];
  const rings = bends.thumb.map((at, k) => {
    const to = unit(plus(unit(plus(at, stops[k]!, -1)), k < 2 ? unit(plus(stops[k + 2]!, at, -1)) : [0, 0, 0]));
    const axis = cross(way, to);
    const [last, next] = [plus(at, stops[k]!, -1), k < 2 ? plus(stops[k + 2]!, at, -1) : undefined];
    const lean = next ? length(cross(unit(last), to)) : 0;
    const most = next && lean > 0.05 ? (Math.min(length(last), length(next)) * 0.42) / lean : 1;
    broad = unit(plus(plus(broad, cross(axis, broad)), cross(axis, cross(axis, broad)), 1 / (1 + dot(way, to))));
    way = to;
    const deep = cross(way, broad);
    const [w, d] = [[0.115, 0.108], [0.108, 0.1], [0.08, 0.072]][k]!.map((x) => Math.min(x * thick, most)) as [number, number];
    return ([[-w, -d], [w, -d], [w, d], [-w, d]] as const).map(([a, b]) => plus(plus(at, broad, a), deep, b));
  });
  grow([low[1], high[1], high[0], low[0]], rings);
  return mesh(points, faces);
}

const GRIPS = ["open", "relaxed", "fist", "point"];
const some = (x: number) => +x.toPrecision(3);

/**
 * A hand in one skin: `hand(0.12)` is a left one, `size` metres from the wrist to the longest fingertip, with its wrist at the origin, its fingers to +X,
 * its palm down and its thumb to +Z, as `person()` holds its arms. `.flip()` makes the right one. `hand(bones, "RightHand", { pose: "fist" })` puts it
 * on that bone, on the right side and the right way round, and it follows the bone.
 */
export function hand(size: number, options?: HandOptions): Shape;
export function hand(bones: { [name: string]: Bone }, bone: string, options?: HandOptions): Shape;
export function hand(what: number | { [name: string]: Bone }, second?: string | HandOptions, third?: HandOptions): Shape {
  const on = typeof what === "number" ? undefined : what;
  const options = (on ? third : (second as HandOptions)) ?? {};
  const odd = Object.keys(options).find((k) => !["side", "pose", "fingers", "thick", "size"].includes(k));
  if (odd) throw new Error(`hand: there is no "${odd}". It has pose, side, fingers, thick and, on a bone, size.`);
  const { pose = "relaxed", fingers = 3, thick = 1 } = options;
  if (fingers !== 3 && fingers !== 4) throw new Error(`hand: fingers is ${JSON.stringify(fingers)}. It must be 3 or 4. The thumb is one more.`);
  if (!(typeof thick === "number" && thick >= 0.5 && thick <= 1.5)) throw new Error(`hand: thick is ${JSON.stringify(thick)}. It must be from 0.5 to 1.5.`);
  if (options.side !== undefined && options.side !== "left" && options.side !== "right") throw new Error(`hand: side is ${JSON.stringify(options.side)}. It is "left" or "right".`);

  // Where it goes: the wrist, the way of the fingers and that of the palm.
  let [size, wrist, way, palm, side]: [number, Point, Point, Point, "left" | "right"] = [what as number, [0, 0, 0], [1, 0, 0], [0, -1, 0], options.side ?? "left"];
  if (side === "right") way = [-1, 0, 0];
  let name: string | undefined;
  if (on) {
    if (typeof second !== "string") throw new Error('hand: say which bone it goes on, as in hand(bones, "RightHand"), or give its size first: hand(0.12).');
    name = second;
    const bone = on[name];
    if (!bone) throw new Error(`hand: there is no bone "${name}". The bones are ${Object.keys(on).join(", ")}.`);
    const above = typeof bone.on === "string" ? on[bone.on]?.to : undefined;
    const from = bone.from ?? above;
    if (!from || !bone.to) throw new Error(`hand: ${name} needs both ends, from at the wrist and to at the fingertips, or the hand has no size and no way to point.`);
    if (!bone.palm) throw new Error(`hand: which way does the palm of ${name} face as it was made? Say so on the bone, as in ${name}: { …, palm: [0, -1, 0] }, or use the bones of person().`);
    wrist = from;
    size = options.size ?? length(plus(bone.to, from, -1));
    way = unit(plus(bone.to, from, -1));
    palm = unit(plus(bone.palm, way, -dot(bone.palm, way)));
    side = from[0] < 0 ? "right" : "left";
    if (options.side && options.side !== side) throw new Error(`hand: ${name} is at x = ${some(from[0])}, which is the ${side} side of a figure that looks to +Z, so a ${options.side} hand would be on backwards. Leave side out.`);
  }
  if (!(typeof size === "number" && size > 0 && size < Infinity)) throw new Error(`hand: the size is ${JSON.stringify(size)}. It is how far it is from the wrist to the longest fingertip, in metres: 0.12.`);

  let bends: Bends;
  const places: { [name: string]: Point } = { wrist: [0, 0, 0], palm: [0, -1, 0], fingers: [REACH, 0, 0], thumb: [0, 0, 1] };
  const one = size / REACH;
  if (typeof pose === "object" && pose) {
    const r = pose.hold;
    if (!(typeof r === "number" && r > 0)) throw new Error(`hand: hold is ${JSON.stringify(r)}. It is the radius of what the hand closes around, in metres: { hold: 0.015 }.`);
    if (r > size * 0.4) throw new Error(`hand: a hand of ${some(size)} m can't close around a radius of ${some(r)} m. It holds up to ${some(size * 0.4)} m. Make the handle thinner, or lay an open hand on it.`);
    // Closed any further, the fingertips would go through the palm.
    const held = around(Math.max(r / one, 0.035), fingers);
    bends = held;
    Object.assign(places, { hold: held.at, edge: plus(held.at, [0, -r / one, 0]) });
  } else {
    if (!GRIPS.includes(pose)) throw new Error(`hand: there is no pose ${JSON.stringify(pose)}. It is ${GRIPS.map((g) => `"${g}"`).join(", ")} or { hold: 0.015 }, the radius of a handle.`);
    bends = bendsOf(pose, fingers);
  }
  const thumb = side === "left" ? cross(palm, way) : cross(way, palm);
  const [x, y, z] = [way, plus([0, 0, 0], palm, -1), thumb];
  const row = (a: 0 | 1 | 2) => [x[a] * one, y[a] * one, z[a] * one, wrist[a]];
  const made = handed(cage(bends, fingers, thick).subdivide(1), places).matrix([...row(0), ...row(1), ...row(2)]).pivot(...wrist);
  return name ? made.follow(name) : made;
}

/** The hands in a shape and the points of each, which way soever it was turned, mirrored, joined or blended since it was made. */
export function handsIn({ mesh: { co, layers } }: Shape): (Hand & { points: number[] })[] {
  const find = (name: string) => layers.find((l) => carried(l.id)?.kind === "hand" && carried(l.id)!.name === name)?.data;
  const own = find("");
  if (!own) return [];
  const names = ["wrist", "palm", "fingers", "thumb", "hold", "edge"] as const;
  const to = names.map((n) => find(n));
  const at = (k: number, v: number): Point => [co[v * 3]! + to[k]![v * 3]!, co[v * 3 + 1]! + to[k]![v * 3 + 1]!, co[v * 3 + 2]! + to[k]![v * 3 + 2]!];
  // Points that know the same wrist and the same fingers are of one hand.
  const all: { wrist: Point; tips: Point; points: number[] }[] = [];
  for (let v = 0; v < own.length; v++) {
    if (!(own[v]! > 0.999)) continue;
    const [wrist, tips] = [at(0, v), at(2, v)];
    const near = length(plus(tips, wrist, -1)) * 0.1;
    const one = all.find((h) => length(plus(h.wrist, wrist, -1)) < near && length(plus(h.tips, tips, -1)) < near);
    if (one) one.points.push(v);
    else all.push({ wrist, tips, points: [v] });
  }
  return all.filter((h) => h.points.length > 8).map(({ points }) => {
    const mean = (k: number): Point => plus([0, 0, 0], points.reduce((sum, v) => plus(sum, at(k, v)), [0, 0, 0] as Point), 1 / points.length);
    const wrist = mean(0);
    const from = (k: number) => plus(mean(k), wrist, -1);
    const long = from(2);
    const fingers = unit(long);
    const palm = unit(plus(from(1), fingers, -dot(from(1), fingers)));
    const side = dot(cross(palm, fingers), from(3)) > 0 ? "left" : "right";
    const thumb = side === "left" ? cross(palm, fingers) : cross(fingers, palm);
    const middle = to[4] && points.every((v) => [0, 1, 2].some((a) => to[4]![v * 3 + a] !== 0)) ? mean(4) : undefined;
    return { side, palm, fingers, thumb, wrist, size: length(long), ...(middle && { hold: { at: middle, axis: thumb, radius: length(plus(mean(5), middle, -1)) } }), points };
  });
}

/** The hands in a shape: which side each is of, and which way its palm, its fingers and its thumb look now. Of `hand({ hold })` also the
 * middle, the way and the radius of what it closes around. */
export const handOf = (shape: Shape): Hand[] => handsIn(shape).map(({ points: _, ...rest }) => rest);
