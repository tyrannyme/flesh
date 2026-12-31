import type { Moving } from "./motion.ts";
import { MORPH } from "./kernel.ts";
import { back, times, type Matrix, type Track } from "./rig.ts";
import type { Shape, Point } from "./shape.ts";
import { cross, dot, length, plus, unit } from "./spin.ts";

/** What eyes look at: a place, the middle of a bone or of a part by its name, or "ahead", the way they were made to look. */
export type Aim = string | Point;

/** Eyes don't glide, they jump: so long before a key they leave what they looked at, in seconds. */
const JUMP = 0.12;
const RATE = 30;
export const GAZE = ["lookLeft", "lookRight", "lookUp", "lookDown"];

/** One part with eyes in it: the back of the ball and its front, and how far the front goes in each of the four forms. */
export interface Eyes { path: string; node: string; morphs: string[]; from: Point; front: Point; ways: Point[] }

/** Reads it from a shape as it lies in the file. Two eyes in one part look the same way, from the middle between them. */
export function eyesOf(path: string, node: string, shape: Shape, morphs: string[], marks: ArrayLike<number>): Eyes {
  const layer = shape.mesh.layers.find((l) => l.id === MORPH)!;
  const { co } = shape.mesh;
  const middle = (mark: number, f: (v: number) => Point): Point => {
    let [sum, n] = [[0, 0, 0] as Point, 0];
    for (let v = 0; v < marks.length; v++) if (marks[v] === mark) (sum = plus(sum, f(v))), n++;
    if (!n) throw new Error(`moving: ${path} has an eye, but no longer the points it had. Leave .remesh() and .simplify() away from eyes.`);
    return plus([0, 0, 0], sum, 1 / n);
  };
  const at = (v: number): Point => [co[v * 3]!, co[v * 3 + 1]!, co[v * 3 + 2]!];
  return {
    path, node, morphs,
    from: plus(plus([0, 0, 0], middle(1, at), 0.5), middle(2, at), 0.5),
    front: middle(2, at),
    ways: GAZE.map((name) => {
      const k = morphs.indexOf(name) * 3;
      return middle(2, (v) => [layer.data[v * layer.width + k]!, layer.data[v * layer.width + k + 1]!, layer.data[v * layer.width + k + 2]!]);
    }),
  };
}

/** How much of each form turns an eye to a place, both in the eye's own part, and how many degrees aside that is, if it is well past its reach. */
function amounts({ from, front, ways }: Eyes, place: Point): { much: number[]; over: number } {
  const straight = plus(front, from, -1);
  const ahead = unit(straight);
  let to = plus(place, from, -1);
  const [fore, aside] = [dot(to, ahead), length(plus(to, ahead, -dot(to, ahead)))];
  const angle = (Math.atan2(aside, fore) * 180) / Math.PI;
  // Behind the head there is no way to look, so to the side.
  if (fore < aside * 0.3) to = plus(to, ahead, aside * 0.3 - fore);
  const much = [0, 0, 0, 0];
  if (length(to) < 1e-9) return { much, over: 0 };
  for (const [i, j] of [[0, 2], [0, 3], [1, 2], [1, 3]] as const) {
    // straight + a u + b v lies on the way there.
    const [u, v] = [ways[i]!, ways[j]!];
    const all = dot(cross(u, v), to);
    if (Math.abs(all) < 1e-15) continue;
    const [a, b, k] = [-dot(cross(straight, v), to) / all, -dot(cross(u, straight), to) / all, dot(cross(u, v), straight) / all];
    if (a < -1e-9 || b < -1e-9 || k < 0) continue;
    const most = Math.max(a, b, 1);
    (much[i] = Math.max(a, 0) / most), (much[j] = Math.max(b, 0) / most);
    const way = plus(plus(straight, u, much[i]!), v, much[j]!);
    // A little past its reach nobody sees.
    return { much, over: dot(unit(way), unit(plus(place, from, -1))) < 0.94 ? angle : 0 };
  }
  return { much, over: angle };
}

const through = (m: Matrix, p: Point): Point => [0, 1, 2].map((r) => m[r * 4]! * p[0] + m[r * 4 + 1]! * p[1] + m[r * 4 + 2]! * p[2] + m[r * 4 + 3]!) as unknown as Point;

/** The times and aims of a clip, checked. */
export function aims(clip: string, look: unknown): [number, Aim][] {
  const good = (x: unknown): x is Aim => typeof x === "string" || (Array.isArray(x) && x.length === 3 && x.every(Number.isFinite));
  const pairs = good(look) ? [[0, look] as [number, Aim]] : look && typeof look === "object" && !Array.isArray(look) ? Object.entries(look).map(([t, x]) => [Number(t), x] as [number, Aim]) : [];
  const wrong = pairs.find(([t, x]) => !(t >= 0) || !good(x));
  if (!pairs.length || wrong) throw new Error(`moving: look in the clip ${clip} is ${JSON.stringify(wrong ? wrong[1] : look)}. Say what the eyes look at: look: "LeftHand", or a place, look: [0, 1, 2], or at each second, look: { 0: "ahead", 1: "LeftHand" }.`);
  return pairs.sort((a, b) => a[0] - b[0]);
}

/** Turns all eyes of the model toward what a clip says they look at. `find` gives the place of a name in the model as it was made, and
 * the part of the file that carries it. */
export function aimed(motion: Moving, clip: string, look: [number, Aim][], seconds: number, eyes: Eyes[], find: (name: string) => { node: string; at: Point }): void {
  const { loop, tracks } = motion.clips.find((c) => c.name === clip)!;
  const long = Math.max(seconds, look.at(-1)![0], tracks.length ? motion.long(clip) : 0);
  if (long * RATE > 1e6) throw new Error(`moving: look in the clip ${clip} takes too many samples at ${RATE} a second. Give it a shorter time.`);
  const keys: [number, Aim][] = [...look];
  if (loop && keys[0]![0] > 0) keys.unshift([0, keys.at(-1)![1]]);
  if (loop && keys.at(-1)![0] < long) keys.push([long, keys[0]![1]]);
  const rest = motion.places();
  const spots = new Map<string, { node: string; at: Point }>();
  for (const [, aim] of keys)
    if (typeof aim === "string" && aim !== "ahead" && !spots.has(aim)) {
      const { node, at } = find(aim);
      spots.set(aim, { node, at: through(back(rest.get(node)!)!, at) });
    }
  const moments = Array.from({ length: Math.floor(long * RATE + 1e-6) + 1 }, (_, i) => i / RATE);
  if (long - moments.at(-1)! > 1e-6) moments.push(long);
  let worst = { over: 0, at: 0 };
  const now = moments.map((t) => {
    const stands = motion.places(clip, t);
    let i = 0;
    while (i + 1 < keys.length && keys[i + 1]![0] <= t) i++;
    const next = keys[i + 1];
    const s = next ? Math.min(Math.max((t - next[0] + JUMP) / Math.min(JUMP, next[0] - keys[i]![0]), 0), 1) : 0;
    return eyes.map((e) => {
      const into = back(stands.get(e.node)!);
      const toward = (aim: Aim) => {
        if (aim === "ahead" || !into) return [0, 0, 0, 0];
        const spot = typeof aim === "string" ? spots.get(aim)! : undefined;
        const { much, over } = amounts(e, through(into, spot ? through(stands.get(spot.node)!, spot.at) : (aim as Point)));
        if (over > worst.over) worst = { over, at: t };
        return much;
      };
      const [a, b] = [toward(keys[i]![1]), s > 0 ? toward(next![1]) : undefined];
      return b ? a.map((x, k) => x + (b[k]! - x) * s * s * (3 - 2 * s)) : a;
    });
  });
  if (worst.over) motion.notes.push(`In the clip ${clip}, the eyes should look ${Math.round(worst.over)} degrees away from where the head faces, up, down or aside, at ${+worst.at.toFixed(2)} s, and turn as far as they can. Turn the head there as well.`);
  eyes.forEach((e, n) => {
    const had = tracks.findIndex((t) => t.part === e.node && t.what === "morphs");
    const before: Track | undefined = tracks[had];
    const still = !before && now.every((all) => all[n]!.every((x, k) => Math.abs(x - now[0]![n]![k]!) < 1e-9));
    const at = still ? [0, moments.at(-1)!].slice(0, long ? 2 : 1) : [...new Set([...moments, ...Array.from(before?.times ?? [])])].sort((a, b) => a - b);
    const values = at.flatMap((t) => {
      const row = before ? motion.moment(before, t) : e.morphs.map(() => 0);
      let i = 0;
      while (i + 1 < moments.length && moments[i + 1]! <= t) i++;
      const j = Math.min(i + 1, moments.length - 1);
      const far = j > i ? (t - moments[i]!) / (moments[j]! - moments[i]!) : 0;
      GAZE.forEach((name, k) => (row[e.morphs.indexOf(name)]! += now[i]![n]![k]! * (1 - far) + now[j]![n]![k]! * far));
      return row;
    });
    const track: Track = { part: e.node, what: "morphs", times: at, values, ...(still && { hold: true }) };
    if (had >= 0) tracks[had] = track;
    else tracks.push(track);
  });
}
