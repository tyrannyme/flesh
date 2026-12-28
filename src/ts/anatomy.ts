import { maths } from "./kernel.ts";
import type { Matrix } from "./rig.ts";
import type { Point } from "./shape.ts";
import { cross, dot, length, plus, unit } from "./spin.ts";

// How a body bends. The ranges are those of a supple person, after the tables that physiotherapists use (American Academy of Orthopaedic
// Surgeons, "Joint Motion"), with about 20 degrees more, since a cartoon exaggerates. What is past them looks broken, not lively.

/** A bone as these checks see it: where it was made, what it hangs on, and which way a hand's palm faced then. */
export interface Limb { name: string; from: Point; to: Point; on: number; palm?: Point }
/** Something a body can't do: which bone, how far past what it can do in degrees, and in words. */
export interface Wrong { bone: string; by: number; says: string }

const acos = maths("acos");
const degrees = (x: number) => (acos(Math.min(1, Math.max(-1, x))) * 180) / Math.PI;
const between = (a: Point, b: Point) => degrees(dot(unit(a), unit(b)));
/** What of `a` is square to `b`. */
const aside = (a: Point, b: Point) => plus(a, unit(b), -dot(a, unit(b)));
const spin = (m: Matrix, p: Point): Point => [m[0]! * p[0] + m[1]! * p[1] + m[2]! * p[2], m[4]! * p[0] + m[5]! * p[1] + m[6]! * p[2], m[8]! * p[0] + m[9]! * p[1] + m[10]! * p[2]];
/** The other way, for a matrix that only turns. */
const unspin = (m: Matrix, p: Point): Point => [m[0]! * p[0] + m[4]! * p[1] + m[8]! * p[2], m[1]! * p[0] + m[5]! * p[1] + m[9]! * p[2], m[2]! * p[0] + m[6]! * p[1] + m[10]! * p[2]];

interface Chain { body: number; upper: number; lower: number; end: number; left: boolean; name: string }
export interface Anatomy { arms: Chain[]; legs: Chain[]; bones: Limb[]; head: number; chest: number }

/** The arms and legs among these bones: each ends in one called a hand, a wrist or a foot, or that is known to carry a hand, and has two
 * bones above it. */
export function anatomy(bones: readonly Limb[], carries: ReadonlySet<number> = new Set()): Anatomy | undefined {
  const above = (k: number): number[] => (k < 0 ? [] : [k, ...above(bones[k]!.on)]);
  const ends = (word: RegExp, known: ReadonlySet<number>) => {
    const one = (k: number) => known.has(k) || (word.test(bones[k]!.name) && !/thumb|finger|tip|toe/i.test(bones[k]!.name));
    return bones.flatMap((b, k) => (one(k) && !above(b.on).some(one) ? [k] : []));
  };
  const headed = bones.some((b) => /head/i.test(b.name));
  const chains = (found: number[]): Chain[] =>
    found.flatMap((end) => {
      const [lower = -1, upper = -1, body = -1] = above(bones[end]!.on);
      // What carries both hands is the body, not an upper arm.
      const shared = (k: number) => k < 0 || found.some((other) => other !== end && above(other).includes(k));
      if (shared(lower)) return [];
      const top = shared(upper) ? lower : upper;
      if (found.length === 1 && Math.abs(bones[top]!.from[0]) < length(plus(bones[top]!.to, bones[top]!.from, -1)) * 0.1) return [];
      return [{ body: shared(upper) ? upper : body, upper: shared(upper) ? -1 : upper, lower, end, left: bones[top]!.from[0] > 0, name: bones[end]!.name }];
    });
  const arms = chains(ends(headed ? /hand|wrist/i : /hand/i, carries));
  const legs = arms.length ? chains(ends(/foot|ankle|boot|shoe/i, new Set())) : [];
  const head = bones.findIndex((b) => /^head$/i.test(b.name));
  // The bone that both arms and the neck hang on.
  const chest = above(head).slice(1).find((k) => arms.every((a) => above(a.lower).includes(k))) ?? -1;
  return arms.length ? { arms, legs, bones: [...bones], head, chest } : undefined;
}

/** What is wrong with a body whose bones are turned like this since they were made: `turns` has a matrix for each. */
export function broken({ arms, legs, bones, head, chest }: Anatomy, turns: readonly Matrix[]): Wrong[] {
  const out: Wrong[] = [];
  const n = (x: number) => Math.round(x);
  const say = (k: number, by: number, says: string) => void (by > 0 && out.push({ bone: bones[k]!.name, by, says }));
  const way = (k: number): Point => unit(plus(bones[k]!.to, bones[k]!.from, -1));
  /** A way that was `p` when bone `k` was made, now, as the body it hangs on sees it. */
  const seen = (body: number, k: number, p: Point): Point => {
    const now = spin(turns[k]!, p);
    return unit(body < 0 ? now : unspin(turns[body]!, now));
  };
  if (head >= 0) {
    const [up, front] = [seen(chest, head, [0, 1, 0]), seen(chest, head, [0, 0, 1])];
    const tilt = between(up, [0, 1, 0]);
    say(head, tilt - 95, `is bent ${n(tilt)}° at the neck. A neck bends up to about 60°`);
    // Turned around the neck, when it is not lying on a shoulder.
    const turned = tilt < 90 ? between(aside(front, up), aside([0, 0, 1], up)) : 0;
    say(head, turned - 110, `is turned ${n(turned)}° away from the chest. A neck turns up to about 80°`);
  }
  for (const { body, upper, lower, end, left } of arms) {
    const side = left ? 1 : -1;
    const fore = seen(body, lower, way(lower));
    if (upper >= 0) {
      const arm = seen(body, upper, way(upper));
      const bend = between(arm, fore);
      say(lower, bend - 160, `is folded ${n(bend)}° at the elbow, which goes into the upper arm. An elbow bends up to about 145°`);
      // Where no elbow lets the forearm go: behind the back of an arm held out or down, outward from one held forward or up.
      const flat: Point = [arm[2], 0, -arm[0]];
      const open = Math.max(0, Math.min(1, (Math.sqrt(arm[0] ** 2 + arm[2] ** 2) - 0.25) / 0.35));
      const never = unit(plus(plus([0, 0, 0], flat, side * open), arm[1] > 0 ? [side, 0, 0] : [0, 0, -1], 1 - open + 1e-9));
      const goes = aside(fore, arm);
      const off = between(goes, aside(never, arm));
      if (bend > 25) say(lower, 50 - off, `bends the wrong way at the elbow: the forearm goes ${arm[1] < -0.6 ? "backward" : "outward, away from the body"}. Bend it forward or across the body, or turn ${bones[upper]!.name} so that the elbow points back or down`);
    }
    // The hand on the forearm: how far it is bent, and which way its thumb is.
    const hand = seen(body, end, way(end));
    const straight = seen(body, lower, way(end));
    const tilt = Math.max(between(hand, fore) > 100 ? between(hand, fore) : 0, between(hand, straight));
    say(end, tilt - 100, `is bent ${n(tilt)}° at the wrist. A wrist bends up to about 80°`);
    const palm = bones[end]!.palm;
    if (!palm) continue;
    const fingers = way(end);
    const facing = unit(aside(palm, fingers));
    const thumb = left ? cross(facing, fingers) : cross(fingers, facing);
    const thumbs = seen(body, end, thumb);
    const lean = Math.abs(90 - between(thumbs, fore));
    if (lean > 55) {
      say(end, lean - 55, `is bent ${n(lean)}° sideways at the wrist, toward its thumb or away from it. A wrist does that only by about 30°. Turn the forearm instead, so that what the hand holds points where it should`);
      continue;
    }
    const [now, was] = [aside(thumbs, fore), aside(seen(body, lower, thumb), fore)];
    // A thumb rests on top of a forearm held out, in front of one that hangs, and behind one held up. From there it goes to either side.
    const home = aside([0, 1, -fore[1]], fore);
    const off = length(home) > 0.1 ? between(now, home) : 0;
    const twist = length(was) > 0.3 ? between(now, was) : 0;
    if (off > 150) say(end, off - 150, `is on backwards: its thumb is ${fore[1] < -0.6 ? "behind" : fore[1] > 0.6 ? "in front of" : "under"} the forearm, ${n(off)}° from where it rests, and it goes only about 90° to either side. Turn it around the forearm, with a palm in reach() or a turn of its own, or make it as the other hand`);
    else say(end, twist - 130, `is twisted ${n(twist)}° around the forearm, away from how the forearm was made. Turn the whole arm, from the shoulder`);
  }
  for (const { body, upper, lower, end } of legs) {
    const shin = seen(body, lower, way(lower));
    const front = (leg: Point) => cross(leg, [1, 0, 0]);
    let ahead: Point = seen(body, lower, front(way(lower)));
    if (upper >= 0) {
      const thigh = seen(body, upper, way(upper));
      const bend = between(thigh, shin);
      say(lower, bend - 165, `is folded ${n(bend)}° at the knee, which goes into the thigh. A knee bends up to about 150°`);
      const knee = front(thigh);
      let backward = false;
      if (bend > 20 && length(knee) > 0.35) {
        const off = between(aside(shin, thigh), plus([0, 0, 0], knee, -1));
        say(lower, off - 105, "bends the wrong way at the knee: the shin goes forward. Around x, more than 0 takes a hanging shin back");
        backward = off > 105;
      }
      // A knee that bends the wrong way says nothing about the foot, so the shin itself does.
      if (bend > 35 && !backward) ahead = aside(thigh, shin);
    }
    const toes = aside(seen(body, end, way(end)), shin);
    if (length(toes) < 0.35 || length(aside(way(end), way(lower))) < 0.35) continue;
    const off = between(toes, aside(ahead, shin));
    say(end, off - 80, `points ${off > 130 ? "backward" : "sideways"}, ${n(off)}° from where the knee looks. A foot turns only about 45°`);
  }
  return out;
}

/** A close look at a hand or the head: the box it fills, and the sides it is seen from. */
export interface Look { bone: string; what: "hand" | "head"; low: Point; high: Point; from: Point[] }

/** The places of a body that people look at first, where they are when its bones are moved like this. */
export function looks({ arms, bones, head }: Anatomy, moves: readonly Matrix[]): Look[] {
  const put = (k: number, p: Point) => plus(spin(moves[k]!, p), [moves[k]![3]!, moves[k]![7]!, moves[k]![11]!]);
  const around = (k: number, wide: number): Pick<Look, "low" | "high"> => {
    const { from, to } = bones[k]!;
    const middle = put(k, plus(plus([0, 0, 0], from, 0.5), to, 0.5));
    const r = length(plus(to, from, -1)) * wide;
    return { low: plus(middle, [-r, -r, -r]), high: plus(middle, [r, r, r]) };
  };
  const hands = arms.flatMap(({ end, left }): Look[] => {
    const { name, from, to, palm } = bones[end]!;
    if (!palm) return [];
    const fingers = unit(plus(to, from, -1));
    const facing = unit(aside(palm, fingers));
    const thumb = left ? cross(facing, fingers) : cross(fingers, facing);
    const [p, t] = [unit(spin(moves[end]!, facing)), unit(spin(moves[end]!, thumb))];
    return [{ bone: name, what: "hand", ...around(end, 1.15), from: [p, plus([0, 0, 0], p, -1), t, [0.35, 0.2, 1]] }];
  });
  return head < 0 ? hands : [...hands, { bone: bones[head]!.name, what: "head", ...around(head, 1), from: [[0, 0.05, 1], [0.7, 0.15, 1], [1, 0.05, 0.001], [-0.7, 0.15, 1]] }];
}

/** The bones that are measured: only for these can a script say that something is meant. */
export const measured = ({ arms, legs, bones, head }: Anatomy): string[] => [...(head < 0 ? [] : [head]), ...[...arms, ...legs].flatMap((c) => (c.upper < 0 ? [c.end] : [c.lower, c.end]))].map((k) => bones[k]!.name);
