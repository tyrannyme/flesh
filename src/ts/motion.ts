import { anatomy, broken, looks, measured, type Anatomy, type Look, type Wrong } from "./anatomy.ts";
import { along, slopes } from "./ease.ts";
import { aimed, aims, eyesOf, GAZE, type Aim } from "./look.ts";
import { byNode, saved, rebind, revise, type Changes } from "./model.ts";
import { clipsOf, open, own, playback, said } from "./read.ts";
import { glb, type Part, type Place } from "./glb.ts";
import { call, MATERIAL, maths, MORPH, op, WEIGHT, type Layer } from "./kernel.ts";
import { composed } from "./person.ts";
import { back, NOWHERE, placed, times, type Clip, type Extras, type Matrix, type Skeleton, type Track } from "./rig.ts";
import { ball, carried, join, reopened, rod, Shape, type Point } from "./shape.ts";
import type { Parts } from "./finish.ts";
import { Socket } from "./socket.ts";
import { after, cross, degrees, dot, length, plus, spun, STILL, turned, undo, unit, type Turn } from "./spin.ts";
import { handsIn, type Hand } from "./hand.ts";

const acos = maths("acos");

/** A run of read-only checks may keep the last transform of each rigid part. */
export let sampling: (model: Moving, eyesAhead?: boolean) => Moving["at"];
type Rigid = Map<Part, { matrix: Matrix; shape: Shape }>;

/** A bone goes from one place to another and turns around the first. `on` is the bone it hangs on. */
export interface Bone {
  /** Left out, it starts where the bone it hangs on ends. */
  from?: Point;
  /** Left out, it ends where the first bone that hangs on it starts. */
  to?: Point;
  on?: string;
  /** False for one that only carries the bones on it, such as a root on the ground: no point follows it. */
  bends?: boolean;
  /** For a hand: which way its palm faces as it was made, such as [0, -1, 0]. The build then checks in every clip that it is on the right way. */
  palm?: Point;
  /** How its own axes lie in the file, in quarter turns, for engines that want them a certain way. Poses are the same whatever it is. */
  rest?: Turn;
}
/** What a part or a bone does at one moment, away from how it was made: moved by metres, turned by degrees around x, y and z,
 * and scaled. Any other word is a morph of the part, from 0 to 1. */
export interface Pose {
  move?: Point;
  /** Or a list of turns, one after the other. */
  turn?: Point | readonly (Point | Turn)[];
  scale?: number | Point;
  [morph: string]: number | Point | readonly (Point | Turn)[] | undefined;
}
/**
 * What a body does on purpose that no body can, because the brief asks for it: a broken neck, a hand on backwards. For the whole figure one
 * reason, `"a doll sewn together wrong"`, or one for each bone, `{ Head: "snaps round" }`. In a clip also from one second to another:
 * `{ Head: { from: 0.4, to: 1.2, why: "snaps round" } }`. The build lists it, and still checks everything else.
 */
export type Unnatural = string | { [bone: string]: string | { from?: number; to?: number; why: string } };
/** Seconds, and the pose at each. */
export type Keys = { [seconds: number]: Pose };
/** A list is spread evenly over the `seconds` of the clip. In one that loops, the first pose follows the last. */
export type Moves = { [thing: string]: Keys | readonly Pose[] | Frames | Unnatural | Aim | { [seconds: number]: Aim } | Extras | readonly string[] | boolean | number | string | undefined; loop?: boolean; ease?: boolean; seconds?: number; pose?: Frames; unnatural?: Unnatural;
  /** What every `eye` of the model looks at: a place, a bone or part by name, or "ahead". Or that for each second. */
  look?: Aim | { [seconds: number]: Aim };
  /** What the face does: morphs by name, for every part that has them. So skin, eyes, lashes, brows and teeth go together:
   * `mood: { 0: {}, 0.4: { happy: 1 } }`. */
  mood?: Keys | readonly Pose[];
  /** How fast it goes over the ground, in metres a second, for a walk or a run in place. The file says it, and the feet are checked against it. */
  speed?: number | Keys;
  /** True for a clip that flies, swims or falls on purpose: the build then leaves the ground out of it. */
  air?: boolean | Keys;
  /** Bones or parts that go into the rest of the figure on purpose, with all that hangs on them: the legs of a hen that sits. */
  tucks?: string | readonly string[] | Keys;
  /** The one of `layers` whose bones it moves. A game can then play it together with a clip of another layer. */
  layer?: string | Keys;
  /** What else a game wants to know of the clip, written into the file as it is: `extras: { throws: 0.36 }`. */
  extras?: Extras | Keys };
/** All poses of a moment, from 0 at the start of the clip to 1 at its end. */
export type Frames = (t: number) => { [thing: string]: Pose };

/** What the tracks of a clip say at one moment, by the path of the part. */
type Now = Map<string, Partial<Record<Track["what"], number[]>>>;

/** Moments in a second at which a curve is written down. */
const RATE = 30;
/** Words with a meaning of their own, so nothing that moves can have them as its name. */
const TAKEN = ["loop", "ease", "seconds", "pose", "unnatural", "look", "mood"];
const REST = { move: [0, 0, 0], turn: [0, 0, 0], scale: [1, 1, 1] } as const;

// File tracks have typed arrays, spherical interpolation for turns and sometimes cubic tangents.
const fileMoment = (t: Track, at: number) => said(t.times as Float64Array, t.values as Float64Array, "curved" in t ? "CUBICSPLINE" : t.hold ? "STEP" : "LINEAR", at, t.what === "turn");

/** A model that moves. */
export class Moving {
  /** A finished file keeps its own bind matrices, joint order and animation samplers. */
  file?: Uint8Array;
  #play?: ReturnType<typeof playback>;
  /** The model as it was made, in place. */
  readonly still: Part[];
  /** The same for a file: parts in places of their own, and the bones. */
  readonly parts: Part[];
  readonly skeletons: Skeleton[];
  readonly clips: Clip[];
  /** What is probably not meant. */
  readonly notes: string[];
  /** What no body can do and is meant, as the script says. */
  readonly meant: string[] = [];
  /** Whether hands made with `hand()` are in it. */
  handed = false;
  constructor(still: Part[], parts: Part[], skeletons: Skeleton[], clips: Clip[], notes: string[]) {
    this.still = still;
    this.parts = parts;
    this.skeletons = skeletons;
    this.clips = clips;
    this.notes = notes;
  }

  /** How long a clip takes, in seconds. Of clips that play together, as "run+shoot", the longest counts, and of those only the ones that end. */
  long(clip: string): number {
    const all = this.played(clip);
    const once = all.filter((c) => !c.loop);
    return Math.max(...(once.length ? once : all).map(ends));
  }
  /** Whether it goes on from its end to its start. */
  loops = (clip: string): boolean => this.played(clip).every((c) => c.loop);
  /** The clips of a name: one, or for "run+aim" those that play together. */
  played(name: string): Clip[] {
    if (!name.includes("+") || this.clips.some((c) => c.name === name)) return [this.#clip(name)];
    const all = name.split("+").map((n) => this.#clip(n));
    all.forEach((c, k) => {
      for (const b of all.slice(0, k)) {
        const both = c.tracks.find((t) => b.tracks.some((o) => o.part === t.part && o.what === t.what));
        if (both) throw new Error(`${b.name} and ${c.name} can't play together: both move ${both.part.split(".").pop()}. Give each clip a layer of its own, as in moving(parts, { bones, layers: { legs: "Hips", arms: "Spine" }, clips }).`);
      }
    });
    return all;
  }
  #clip(name: string): Clip {
    const found = this.clips.find((c) => c.name === name);
    if (!found) throw new Error(`There is no clip named ${name}. ${this.clips.length ? `The clips are ${this.clips.map((c) => c.name).join(", ")}.` : "The model has none."}`);
    return found;
  }

  #now(clip: string, seconds: number): Now {
    const now: Now = new Map();
    const all = this.played(clip);
    for (const c of all) {
      const long = ends(c);
      const at = all.length > 1 && c.loop && long ? seconds % long : seconds;
      for (const t of c.tracks) now.set(t.part, { ...now.get(t.part), [t.what]: this.moment(t, at) });
    }
    return now;
  }
  /** Where each part of the file stands, by its path. */
  #stands(now: Now): Map<string, Matrix> {
    const stands = new Map<string, Matrix>();
    const walk = (part: Part, path: string, above: Matrix): void => {
      const { at, turn, scale } = now.get(path) ?? {};
      const here = times(above, placed({ ...part.place, ...(at && { at: at as unknown as Point }), ...(turn && { turn: turn as unknown as NonNullable<Place["turn"]> }), ...(scale && { scale: scale as unknown as Point }) }));
      stands.set(path, here);
      for (const p of part.parts) walk(p, `${path}.${p.name}`, here);
    };
    for (const p of this.parts) walk(p, p.name, NOWHERE);
    return stands;
  }
  /** The same at a moment of a clip, or as it was made. */
  places = (clip?: string, seconds = 0): Map<string, Matrix> => this.#stands(clip === undefined ? new Map() : this.#now(clip, seconds));
  moment = moment;

  /** How each of these bones is turned and moved at a moment, away from how it was made. */
  bones(names: readonly string[], clip: string, seconds: number): Matrix[] {
    const [stands, rest] = [this.#stands(this.#now(clip, seconds)), this.#stands(new Map())];
    return names.map((n) => this.went.get(`\0${n}`)!).map((path) => times(stands.get(path)!, back(rest.get(path)!)!));
  }

  /** Its arms and legs, if it has any. */
  body: Anatomy | undefined;
  /** Each hand and the head, close by, at a moment of a clip. Left out, each hand is seen when it is turned furthest from how it was made. */
  looks(clip?: string, seconds = 0): (Look & { clip: string | undefined; at: number })[] {
    const { body } = this;
    if (!body) return [];
    const names = body.bones.map((b) => b.name);
    const still = names.map(() => NOWHERE);
    if (clip !== undefined) return looks(body, this.bones(names, clip, seconds)).map((l) => ({ ...l, clip, at: seconds }));
    const moments = this.clips.flatMap((c) => Array.from({ length: 12 }, (_, k) => ({ clip: c.name, at: (this.long(c.name) * k) / 12 }))).map((m) => ({ ...m, moves: this.bones(names, m.clip, m.at) }));
    return looks(body, still).map((one, i) => {
      const bone = names.indexOf(one.bone);
      const far = (m: Matrix) => 3 - m[0]! - m[5]! - m[10]!;
      const most = moments.reduce<(typeof moments)[number] | undefined>((a, b) => (far(b.moves[bone]!) > (a ? far(a.moves[bone]!) + 1e-6 : 1e-3) ? b : a), undefined);
      return { ...(most ? looks(body, most.moves)[i]! : one), clip: most?.clip, at: most?.at ?? 0 };
    });
  }
  /** The model as it stands at a moment of a clip. */
  at(clip: string, seconds: number): Part[] {
    return this.#pose(clip, seconds);
  }
  static {
    sampling = (model, eyesAhead) => {
      const rigid: Rigid = new Map();
      return (clip, seconds) => model.#pose(clip, seconds, rigid, eyesAhead);
    };
  }
  #pose(clip: string, seconds: number, rigid?: Rigid, eyesAhead = false): Part[] {
    if (this.file) {
      const all = this.played(clip);
      return (this.#play ??= playback(this.file))({ together: all.map((c) => ({
        clip: this.clips.indexOf(c), at: all.length > 1 && c.loop && ends(c) ? seconds % ends(c) : seconds,
      })) });
    }
    const now = this.#now(clip, seconds);
    const stands = this.#stands(now);
    const seen = new Map<string, Shape>();
    const bent: { part: Part; path: string }[] = [];
    const walk = (part: Part, path: string): void => {
      const here = stands.get(path)!;
      if (part.skeleton) bent.push({ part, path });
      else if (part.shape) {
        let weights = now.get(path)?.morphs;
        if (eyesAhead && weights && part.morphs && part.shape.mesh.layers.some((l) => carried(l.id)?.kind === "eye")) {
          const names = part.morphs;
          weights = weights.map((w, i) => GAZE.includes(names[i]!) ? 0 : w);
        }
        const last = weights ? undefined : rigid?.get(part);
        if (last && here.every((x, k) => Object.is(x, last.matrix[k]))) seen.set(path, last.shape);
        else {
          const shape = grown(part, weights).matrix(here);
          if (!weights) rigid?.set(part, { matrix: here, shape });
          seen.set(path, shape);
        }
      }
      for (const p of part.parts) walk(p, `${path}.${p.name}`);
    };
    for (const p of this.parts) walk(p, p.name);
    const rest = bent.length ? this.#stands(new Map()) : undefined;
    const rigs = new Map<string, Matrix[]>();
    for (const { part, path } of bent) {
      const name = part.skeleton!;
      if (!rigs.has(name)) rigs.set(name, this.skeletons.find((s) => s.name === name)!.bones.map((b) => times(stands.get(b)!, back(rest!.get(b)!)!)));
      const moves = rigs.get(name)!;
      const shape = grown(part, now.get(path)?.morphs);
      const pull = shape.mesh.layers.find((l) => l.id === WEIGHT)!;
      let v = 0;
      seen.set(path, shape.move((p) => {
        const sum: [number, number, number] = [0, 0, 0];
        for (let b = 0; b < moves.length; b++) {
          const w = pull.data[v * pull.width + b]!;
          const m = moves[b]!;
          if (w) for (let r = 0; r < 3; r++) sum[r] = sum[r]! + w * (m[r * 4]! * p[0] + m[r * 4 + 1]! * p[1] + m[r * 4 + 2]! * p[2] + m[r * 4 + 3]!);
        }
        v++;
        return sum;
      }));
    }
    const put = (parts: Part[], above: string): Part[] =>
      parts.map((p) => {
        const path = above + p.name;
        return { ...p, ...(p.shape && { shape: seen.get(this.went.get(path)!)! }), parts: put(p.parts, `${path}.`) };
      });
    return put(this.still, "");
  }
  /** Where each part of the model is among the parts of the file. */
  went = new Map<string, string>();
  /** Where each bone is among the parts of the file. */
  get joints(): string[] {
    return [...this.went].flatMap(([name, path]) => (name.startsWith("\0") ? [path] : []));
  }
  /** The parts and groups that fly free on purpose. */
  loose: readonly string[] = [];
  /** The clips that leave the ground on purpose. */
  air = new Set<string>();
  /** What each clip tucks into the figure on purpose. */
  tucks = new Map<string, readonly string[]>();
}

/** A shape with its morphs on by these amounts. */
function grown(part: Part, amounts: readonly number[] | undefined): Shape {
  const layer = part.shape!.mesh.layers.find((l) => l.id === MORPH);
  if (!layer || !amounts?.some((x) => x)) return part.shape!;
  let v = 0;
  return part.shape!.move((p) => {
    const at = v++ * layer.width;
    return p.map((x, a) => amounts.reduce((sum, much, k) => sum + much * layer.data[at + k * 3 + a]!, x)) as unknown as Point;
  });
}

const ends = (c: Clip): number => Math.max(...c.tracks.map((t) => t.times[t.times.length - 1]!));

/** What a track says at a moment. */
export function moment(t: Track, seconds: number): number[] {
  const wide = t.values.length / t.times.length;
  let k = 0;
  while (k + 1 < t.times.length && seconds >= t.times[k + 1]!) k++;
  const last = Math.min(k + 1, t.times.length - 1);
  const far = t.hold || last === k ? 0 : Math.min(Math.max((seconds - t.times[k]!) / (t.times[last]! - t.times[k]!), 0), 1);
  const out = Array.from({ length: wide }, (_, i) => t.values[k * wide + i]! * (1 - far) + t.values[last * wide + i]! * far);
  if (t.what !== "turn") return out;
  const long = Math.sqrt(out.reduce((n, x) => n + x * x, 0));
  return out.map((x) => x / long);
}

const three = (what: string, x: unknown): Point => {
  if (!Array.isArray(x) || x.length !== 3 || !x.every(Number.isFinite)) throw new Error(`${what} is ${JSON.stringify(x)}. It must be three numbers, [x, y, z].`);
  return x as unknown as Point;
};
const list = (names: Iterable<string>): string => {
  const all = [...names];
  return all.length > 12 ? `${all.slice(0, 12).join(", ")} and ${all.length - 12} more` : all.join(", ");
};

interface Joint { name: string; from: Point; to: Point; on: number; bends: boolean; rest: Turn; palm?: Point }

/** The bones in an order where each comes after the one it hangs on. */
function skeleton(bones: { [name: string]: Bone }): Joint[] {
  const out: Joint[] = [];
  const entries = Object.entries(bones);
  const add = (name: string, trail: string[]): number => {
    const had = out.findIndex((j) => j.name === name);
    if (had >= 0) return had;
    if (trail.includes(name)) throw new Error(`moving: the bones ${trail.join(", ")} hang on each other in a circle. One of them must hang on nothing.`);
    if (TAKEN.includes(name)) throw new Error(`moving: a bone can't be named "${name}", because a clip has its own ${name}. Give it another name.`);
    if (name.includes(".")) throw new Error(`moving: the bone "${name}" has a dot in its name. Write it without.`);
    const bone = bones[name]!;
    if (!bone || typeof bone !== "object") throw new Error(`moving: the bone ${name} is ${JSON.stringify(bone)}. Write ${name}: { from: [x, y, z], to: [x, y, z], on: "the bone it hangs on" }.`);
    const odd = Object.keys(bone).find((k) => !["from", "to", "on", "bends", "rest", "palm"].includes(k));
    if (odd) throw new Error(`moving: the bone ${name} has "${odd}". A bone has from, to and on.`);
    if (bone.on !== undefined && !(bone.on in bones)) throw new Error(`moving: the bone ${name} hangs on "${bone.on}", which is no bone. The bones are ${list(Object.keys(bones))}.`);
    const on = bone.on === undefined ? -1 : add(bone.on, [...trail, name]);
    const from = bone.from ?? out[on]?.to;
    if (!from) throw new Error(`moving: the bone ${name} hangs on nothing, so it needs a place to start: from: [x, y, z].`);
    const to = bone.to ?? entries.find(([, b]) => b?.on === name && b.from)?.[1].from;
    if (!to) throw new Error(`moving: where does the bone ${name} end? Give it to: [x, y, z].`);
    return out.push({ name, from: three(`moving: from of the bone ${name}`, from), to: three(`moving: to of the bone ${name}`, to), on, bends: bone.bends !== false, rest: quarters(name, bone.rest), ...(bone.palm && { palm: palmOf(name, bone.palm, from, to) }) }) - 1;
  };
  for (const [name] of entries) add(name, []);
  return out;
}

/** A study to export on its own. Look from the front to see the joints through the figure from two sides. */
export function showBones(figure: Shape | Record<string, Shape>, bones: Record<string, Bone>): Shape {
  const shapes = figure instanceof Shape ? [figure] : Object.values(figure);
  if (!shapes.length || !shapes.every((s) => s instanceof Shape && s.mesh.corners.length))
    throw new Error("showBones: give a shape or the parts returned by model(bytes).");
  const body = join(...shapes.map((s) => new Shape({ ...s.mesh, layers: s.mesh.layers.filter((l) => !carried(l.id)) })));
  const joints = skeleton(bones).filter((j) => j.bends);
  if (!joints.length) throw new Error("showBones: give the bones to draw, as in showBones(old, person(old)).");
  const r = Math.max(...body.size) * 0.005;
  const view = (side: boolean) => {
    const flat = (side ? body.spin(-90) : body).scale(1, 1, 0.02);
    const front = flat.bounds.high[2] + 3 * r;
    const project = ([x, y, z]: Point): Point => [side ? -z : x, y, front];
    const marks = joints.flatMap(({ from, to }) => {
      const a = project(from), b = project(to);
      return [ball(r * 1.7, 12).at(...a).color("#fff09c"),
        ...(length(plus(a, b, -1)) > r ? [rod(a, b, r, 8).color("#ed493d")] : [])];
    });
    return join(flat, ...marks);
  };
  const front = view(false);
  return join(front, view(true).rightOf(front, -12 * r));
}

/** Which way a palm faces, checked: it can't face along its own fingers. */
function palmOf(name: string, palm: Point, from: Point, to: Point): Point {
  const way = three(`moving: palm of the bone ${name}`, palm);
  const fingers = plus(to, from, -1);
  if (!(length(cross(way, fingers)) > length(way) * length(fingers) * 0.5)) throw new Error(`moving: the palm of ${name} faces [${way.join(", ")}], which is along its fingers. A palm faces square to them: down, [0, -1, 0], for an arm held out to the side.`);
  return way;
}

/** A bone's rest, checked: with other than quarter turns, a scale along x would be along none of its axes. */
function quarters(name: string, rest: Turn = STILL): Turn {
  if (![[1, 0, 0], [0, 1, 0]].every((p) => spun(rest, p as unknown as Point).every((x) => Math.abs(x - Math.round(x)) < 1e-6))) throw new Error(`moving: the rest of the bone ${name} is ${JSON.stringify(rest)}. It must be a quaternion of quarter turns. Leave it out unless an engine needs it.`);
  return rest;
}

/** Whether there is nothing but zeros. */
function empty(data: Float64Array): boolean {
  for (let k = 0; k < data.length; k++) if (data[k]) return false;
  return true;
}

/** The one thing that carries a whole shape, as `door.follow("hut")` says it. */
export function carrierOf(shape: Shape): string | undefined {
  const { bones, chains } = unpacked(shape);
  const [only] = bones;
  return bones.size === 1 && !chains.size && only![1].every((x) => x === 1) ? only![0] : undefined;
}

/** What a shape carries for bones and morphs, by name, and the shape without it. */
function unpacked(shape: Shape): { bare: Layer[]; bones: Map<string, Float64Array>; chains: Map<string, Float64Array>; morphs: Map<string, Float64Array>; eye?: Float64Array } {
  const [bones, chains, morphs, bare] = [new Map<string, Float64Array>(), new Map<string, Float64Array>(), new Map<string, Float64Array>(), [] as Layer[]];
  let eye: Float64Array | undefined;
  for (const l of shape.mesh.layers) {
    const c = carried(l.id);
    if (!c || c.kind === "outline") bare.push(l);
    // Painted together, every part gets what any of them has, as zeros.
    else if (empty(l.data)) continue;
    // It stays on the shape as well: the check for what flickers asks where an eye's ball is.
    else if (c.kind === "eye") eye = l.data, bare.push(l);
    else if (c.kind === "hand") continue;
    else ({ bone: bones, chain: chains, morph: morphs })[c.kind].set(c.name, l.data);
  }
  return { bare, bones, chains, morphs, ...(eye && { eye }) };
}

/** Keep the original file even for a model with no clips. Games can still turn its joints. */
function finished(file: Uint8Array): Moving {
  const { parts, skeletons, clips } = open(file);
  const out = new Moving(playback(file)(), parts, skeletons, clips, []);
  out.file = file;
  out.moment = fileMoment;
  const joints = new Set(skeletons.flatMap((s) => s.bones));
  const paths = new Map<string, string>();
  const visit = (parts: Part[], above: string) => {
    for (const p of parts) {
      const path = above + p.name;
      paths.set(p.name, path);
      if (joints.has(p.name)) out.went.set(`\0${p.name}`, path);
      visit(p.parts, path + ".");
    }
  };
  visit(parts, "");
  for (const s of skeletons) s.bones = s.bones.map((b) => paths.get(b)!);
  const seen = new Set<string>();
  for (const c of clips) {
    if (seen.has(c.name)) throw new Error(`moving: more than one clip is called "${c.name}". Give each clip a different name.`);
    seen.add(c.name);
    if (!c.tracks.length) throw new Error(`moving: "${c.name}" has no node tracks. Export it with keys on parts or bones.`);
    for (const t of c.tracks) {
      if (!paths.has(t.part) || !t.what) throw new Error(`moving: the clip "${c.name}" has an unknown target on "${t.part}". Export just the animated scene.`);
      t.part = paths.get(t.part)!;
    }
  }
  return out;
}

/** Use the same key lists, poses, easing and loop checks as for a new model. Here a node already has
 * a rest transform. Its translation is in its parent's space and its scale is along its own axes. */
function additions(edit: ReturnType<typeof revise>, changes: Record<string, Moves | null>): Clip[] {
  const { json, nodes } = edit.revision;
  const things = new Map<string, Thing>();
  const above = new Map<number, { matrix: Matrix; turn: Turn }>();
  function visit(at: number, matrix: Matrix, turn: Turn) {
    above.set(at, { matrix, turn });
    const n = json.nodes[at], local = own(n);
    const here = times(matrix, placed(local)), rotation = after(turn, local.turn ?? STILL);
    for (const child of n.children ?? []) visit(child, here, rotation);
  }
  for (const root of json.scenes[0].nodes) visit(root, NOWHERE, STILL);
  for (const [path, { at, part }] of nodes) {
    const n = json.nodes[at], local = own(n);
    const parent = above.get(at)!;
    things.set(path, {
      path, morphs: part.morphs ?? [], still: n.skin === undefined ? undefined : "skin",
      rest: local.at ?? REST.move, in: parent.turn, own: after(parent.turn, local.turn ?? STILL),
      local: { parent: parent.matrix, scale: local.scale ?? REST.scale },
    });
  }
  const clips: Clip[] = [];
  for (const [name, moves] of Object.entries(changes)) {
    if (moves === null) continue;
    if (moves.look !== undefined || moves.unnatural !== undefined)
      throw new Error(`moving: "${name}" needs eye or anatomy information absent from a finished file. Use poses on its bones and morphs instead.`);
    const does = resolve(name, moves, things, [], new Map());
    const clip = written(name, moves, does, (t) => t.path);
    for (const track of clip.tracks) {
      const { at } = nodes.get(track.part)!;
      const n = json.nodes[at];
      if (n.matrix && track.what !== "morphs") {
        const { at, turn, scale } = own(n);
        Object.assign(n, { translation: at, rotation: turn, scale });
        delete n.matrix;
      }
    }
    for (const [part, source] of edit.followers) {
      const track = clip.tracks.find((t) => t.part === source && t.what === "morphs");
      if (!track || clip.tracks.some((t) => t.part === part && t.what === "morphs")) continue;
      const from = things.get(source)!.morphs, to = things.get(part)!.morphs;
      const columns = to.map((name) => from.indexOf(name));
      const values = Array.from(track.times).flatMap((_, i) => columns.map((k) => k < 0 ? 0 : track.values[i * from.length + k]!));
      clip.tracks.push({ ...track, part, values });
    }
    clips.push(clip);
  }
  return clips;
}

/**
 * Makes a model move: `moving({ body, arm }, { clips: { wave: { loop: true, arm: { 0: {}, 0.4: { turn: [0, 0, 60] }, 0.8: {} } } } })`.
 * A clip says for a part or a bone what it does at each second. With `bones`, parts bend: every point follows the bones near it,
 * unless its shape says otherwise with `follow`. `loose` names the parts that fly free on purpose, such as drops, sparks and what is thrown.
 * `layers` shares the bones out between clips that play at the same time: `{ legs: "Hips", arms: "Spine" }` gives each layer a bone and all that
 * hangs on it, down to where another layer begins.
 */
export function moving(model: Shape | Parts, { bones = {}, layers = {}, clips: requested = {}, unnatural, loose = [], parts: changes, pivots, attach }: Changes & { bones?: { [name: string]: Bone }; layers?: { [name: string]: string }; clips?: { [name: string]: Moves | null }; unnatural?: Unnatural; loose?: string | readonly string[] } = {}): Moving {
  if (!(model instanceof Shape) && (!model || typeof model !== "object")) throw new Error("moving: give it the parts first, as in moving({ body, arm }, { clips }).");
  const original = saved.get(model);
  if (original) {
    changes = byNode(original, changes);
    pivots = byNode(original, pivots);
    attach = byNode(original, attach);
  }
  const binding = !!original && Object.keys(bones).length > 0;
  if (attach && !binding) throw new Error("moving: use attach with a finished model and new bones. On a new shape, write .follow(bone).");
  if (original && (Object.keys(model).length !== original.parts.size || Object.entries(model).some(([key, value]) => value !== original.parts.get(original.aliases.get(key) ?? key)?.shape)))
    throw new Error("moving: the parts returned by model were changed in place. Put the changes in moving(old, { parts: { lid: newLid } }).");
  if (original && !binding) {
    if (Object.keys(layers).length || unnatural !== undefined)
      throw new Error("moving: a finished file keeps its skeleton. Put layer on a clip and leave out layers and unnatural.");
    const edit = changes || pivots || Object.keys(requested).length ? revise(original, { parts: changes, pivots }, requested) : undefined;
    const out = finished(edit ? glb("", edit.meshes, { ...edit, clips: additions(edit, requested) }).bytes : original.file);
    if (edit) out.notes.push(...edit.notes);
    out.loose = [loose].flat();
    for (const [name, moves] of Object.entries(requested)) if (moves) {
      if (moves.air === true) out.air.add(name);
      const tucks = tucked(moves.tucks);
      if (tucks) out.tucks.set(name, tucks);
    }
    return out;
  }
  if (!original && (changes || pivots || Object.values(requested).includes(null))) throw new Error("moving: give the result of model(bytes) first to change a finished model.");
  const joints = skeleton(bones);
  const notes: string[] = [];
  const fresh = original && rebind(original, Object.keys(bones), { parts: changes, pivots, attach }, notes);
  const parts: Parts = fresh?.parts ?? (model instanceof Shape ? { model } : model);
  const clips = Object.fromEntries(Object.entries(requested).filter(([, c]) => c !== null)) as Record<string, Moves>;

  // Every part by its path, such as `left.hand`.
  const shapes = new Map<string, Shape>();
  const groups = new Set<string>();
  const sockets = new Map<string, Socket>();
  const names = new Map<string, string>();
  const still = (from: Parts, above: string): Part[] =>
    Object.entries(from).map(([name, x]) => {
      const path = above + name;
      if (names.has(path)) throw new Error(`moving: "${path}" gives two parts the same path. Give one another name without dots.`);
      names.set(path, name);
      if (TAKEN.includes(name)) throw new Error(`moving: a part can't be named "${name}", because a clip has its own ${name}. Give it another name.`);
      if (x instanceof Shape) {
        if (!x.mesh.corners.length) throw new Error(`moving: ${path} has no faces. Give it a surface or leave it out of the model.`);
        shapes.set(path, x);
        return { name, shape: new Shape({ ...x.mesh, layers: unpacked(x).bare }, x.origin), parts: [] };
      }
      if (x instanceof Socket) {
        sockets.set(path, x);
        return { name, place: { at: x.place, turn: x.turned }, parts: [] };
      }
      if (!x || typeof x !== "object") throw new Error(`moving: ${path} is ${JSON.stringify(x)}, not a shape.`);
      groups.add(path);
      return { name, parts: still(x, `${path}.`) };
    });
  const made = still(parts, "");
  if (!shapes.size) throw new Error("moving: there is no shape in this model.");

  // What a part or a socket hangs on: a bone by its place in the list, or a part or group by its path.
  const carrier = new Map<string, number | string>();
  const jointOf = new Map(joints.map((j, i) => [j.name, i]));
  // A name may be a whole path or any suffix of it. Build the lists only
  // when something follows another part, in the same order as the script.
  const suffixes = (paths: Iterable<string>) => {
    const index = new Map<string, string[]>();
    for (const path of paths) for (let k = 0; ; ) {
      const key = path.slice(k);
      if (!index.has(key)) index.set(key, []);
      index.get(key)!.push(path);
      k = path.indexOf(".", k) + 1;
      if (!k) break;
    }
    return index;
  };
  let byPart: Map<string, string[]> | undefined, byGroup: Map<string, string[]> | undefined;
  const named = (path: string, name: string): number | string | undefined => {
    const bone = jointOf.get(name);
    if (bone !== undefined) return bone;
    const of = (index: Map<string, string[]>) => (index.get(name) ?? []).filter((p) => p !== path);
    if (path !== name && shapes.has(name)) return name;
    const parts = of(byPart ??= suffixes(shapes.keys()));
    const all = parts.length ? parts : of(byGroup ??= suffixes(groups));
    if (all.length > 1 && !all.includes(name)) throw new Error(`moving: ${path} follows "${name}", but ${all.length} parts have that name. Say which: ${list(all.map((p) => `"${p}"`))}.`);
    return all.includes(name) ? name : all[0];
  };
  for (const [path, s] of shapes) {
    const name = carrierOf(s);
    const on = name === undefined ? undefined : named(path, name);
    if (typeof on === "string") carrier.set(path, on);
  }
  const outer = (path: string) => path.slice(0, -names.get(path)!.length - 1) || undefined;
  /** What it hangs on, and what that hangs on, up to the last. */
  const upward = (path: string): string[] => {
    const out = [path];
    for (let on = carrier.get(path) ?? outer(path); typeof on === "string"; on = carrier.get(on) ?? outer(on)) {
      if (out.includes(on)) throw new Error(`moving: ${path} follows ${carrier.get(path)}, which follows ${out.at(-1)}. One of them must stand by itself.`);
      out.push(on);
    }
    return out;
  };
  const rides = [...carrier.keys()].map((path): [string, string[]] => [path, upward(path)]);

  const held = hold(shapes, joints, notes, new Set(carrier.keys()), !!fresh);
  if (joints.length)
    for (const [path, above] of rides) {
      const on = above.slice(1).find((p) => !carrier.has(p))!;
      const by = held.get(on);
      if (!by) throw new Error(`moving: ${path} follows ${on}, a group whose parts are held by bones, each by its own. Let it follow one of them, or a bone: ${list(joints.map((j) => j.name))}.`);
      if (by.weights) throw new Error(`moving: ${path} follows ${on}, which bends. Let it follow a bone: ${list(joints.map((j) => j.name))}. Or let it ride on the skin there, with the shape itself: .follow(${on.split(".").pop()}).`);
      held.set(path, { bone: by.bone });
    }
  const things = new Map<string, Thing>();
  for (const [path, x] of shapes) things.set(path, { path, morphs: [...unpacked(x).morphs.keys()], still: held.get(path)?.weights ? "skin" : undefined, rest: [0, 0, 0], in: STILL, own: STILL });
  // Keep every dot-delimited prefix used by group lookup, even for names containing dots.
  const prefixes = function* (path: string) {
    for (let at = path.indexOf("."); at >= 0; at = path.indexOf(".", at + 1)) yield path.slice(0, at);
  };
  const supported = new Set<string>();
  for (const path of held.keys()) for (const p of prefixes(path)) supported.add(p);
  for (const path of groups) things.set(path, { path, morphs: [], still: supported.has(path) ? "group" : undefined, rest: [0, 0, 0], in: STILL, own: STILL });
  for (const [socket, part] of fresh?.inherited ?? []) {
    const weights = held.get(part)?.weights;
    if (!weights) { carrier.set(socket, part); continue; }
    // Use the same triangle and barycentric shares as a rigid detail laid on a skin.
    const { i, f } = call(op.ride, sockets.get(socket)!.place, [1], [{ ...shapes.get(part)!.mesh, layers: [] }]);
    let best = -1;
    for (let b = 0; b < joints.length; b++) {
      let share = 0;
      for (let k = 0; k < 3; k++) share += f[k]! * weights[i[k]! * joints.length + b]!;
      if (share > best) { best = share; carrier.set(socket, b); }
    }
  }
  for (const [path, { carrier: name }] of sockets) {
    if (name === undefined) continue;
    const on = named(path, name);
    if (on === undefined) throw new Error(`moving: ${path} follows "${name}", which is no part${joints.length ? ` and no bone. The bones are ${list(joints.map((j) => j.name))}` : ""}. The parts are ${list(shapes.keys())}.`);
    if (typeof on === "string" && held.get(on)?.weights) throw new Error(`moving: ${path} follows ${on}, which bends. Let it follow a bone: ${list(joints.map((j) => j.name))}.`);
    if (typeof on === "string" && joints.length && groups.has(on)) throw new Error(`moving: ${path} follows ${on}, a group whose parts are held by bones, each by its own. Let it follow one of them, or a bone: ${list(joints.map((j) => j.name))}.`);
    carrier.set(path, on);
  }

  const layered = shared(layers, joints);
  const script = Object.entries(clips).map(([name, moves]) => ({ name, moves, does: within(name, moves, layered, resolve(name, moves, things, joints, shapes)) }));
  const moved = new Set(script.flatMap((c) => c.does.map((d) => d.thing.path)));

  const shape = (path: string, away: Point): Pick<Part, "shape" | "morphs"> => {
    const s = shapes.get(path)!;
    const { bare, morphs } = unpacked(s);
    const { weights } = held.get(path) ?? {};
    const n = s.mesh.co.length / 3;
    const all = [...morphs.values()];
    const layers = [...bare];
    if (weights) layers.push({ id: WEIGHT, on: 0, width: joints.length, mixes: true, data: weights });
    if (all.length) layers.push({ id: MORPH, on: 0, width: all.length * 3, mixes: true, data: Float64Array.from({ length: n * all.length * 3 }, (_, i) => all[Math.floor(i / 3) % all.length]![Math.floor(i / 3 / all.length) * 3 + (i % 3)]!) });
    return { shape: new Shape({ ...s.mesh, layers }).at(-away[0], -away[1], -away[2]), ...(all.length ? { morphs: [...morphs.keys()] } : {}) };
  };
  // In the file, a part named as a bone says that it is the part.
  const called = (name: string) => (jointOf.has(name) ? `${name} mesh` : name);
  const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const went = new Map<string, string>();
  /** Something in the place it was made, on something that rests at `from` with its axes turned by `rest`. */
  const put = (at: Point, turn: Turn, from: Point, rest: Turn): Place => {
    const way = undo(rest);
    const to = after(way, turn);
    return { at: spun(way, minus(at, from)), ...(to.some((x, a) => Math.abs(x - STILL[a]!) > 1e-12) && { turn: to }) };
  };
  const last = (path: string) => names.get(path)!;
  // Keep the two lists separate. A bone's own parts precede its sockets.
  const hanging = (entries: Iterable<[string, number | string]>) => {
    const on = new Map<number | string, string[]>();
    for (const [path, by] of entries) {
      if (!on.has(by)) on.set(by, []);
      on.get(by)!.push(path);
    }
    return on;
  };
  const attached = hanging(carrier);
  const rigid = hanging([...held].flatMap(([path, h]): [string, number][] => !h.weights && !carrier.has(path) ? [[path, h.bone]] : []));
  const calledOn = (all: string[]) => {
    const counts = new Map<string, number>();
    for (const p of all) counts.set(last(p), (counts.get(last(p)) ?? 0) + 1);
    return (p: string) => counts.get(last(p))! > 1 ? p.replaceAll(".", " ") : called(last(p));
  };
  /** What hangs on this bone, part or group, which is `to` in the file. */
  const carried = (by: number | string, from: Point, rest: Turn, to: string): Part[] => {
    const all = attached.get(by);
    if (!all) return [];
    const name = calledOn(all);
    return all.map((path) => {
      const socket = sockets.get(path);
      if (socket) return { name: last(path), place: put(socket.place, socket.turned, from, rest), parts: [] };
      // Two huts may each have a "door" that hangs on the same thing.
      const own = name(path);
      return place(path, from, own, `${to}.${own}`, rest);
    });
  };
  const place = (path: string, above: Point, name: string, to: string, rest: Turn = STILL): Part => {
    const { origin } = shapes.get(path)!;
    went.set(path, to);
    Object.assign(things.get(path)!, { rest: minus(origin, above), in: rest });
    return { name, ...shape(path, origin), place: put(origin, STILL, above, rest), parts: carried(path, origin, STILL, to) };
  };
  const origins = new Map<string, Point>();
  for (const [s, shape] of shapes) if (!carrier.has(s)) {
    for (const p of prefixes(s)) if (!origins.has(p)) origins.set(p, shape.origin);
  }
  const tree = (from: Part[], above: Point, script: string, file: string): Part[] =>
    from.flatMap((p): Part[] => {
      const path = script + p.name;
      const own = called(p.name);
      const to = file + own;
      if (p.shape) {
        const hung = held.get(path);
        if (carrier.has(path) || (hung && !hung.weights)) return [];
        if (!hung) return [place(path, above, own, to)];
        went.set(path, to);
        return [{ name: own, ...shape(path, [0, 0, 0]), skeleton: "skeleton", parts: [] }];
      }
      const socket = sockets.get(path);
      if (socket) return carrier.has(path) ? [] : [{ name: own, place: put(socket.place, socket.turned, above, STILL), parts: [] }];
      // A group turns where its first part does.
      const here = moved.has(path) ? origins.get(path) ?? above : above;
      went.set(path, to);
      things.get(path)!.rest = minus(here, above);
      const inside = [...tree(p.parts, here, `${path}.`, `${to}.`), ...carried(path, here, STILL, to)];
      if (!inside.length && moved.has(path)) throw new Error(`moving: ${path} has no parts left to move. Move the part they follow instead.`);
      return inside.length ? [{ name: own, place: { at: minus(here, above) }, parts: inside }] : [];
    });
  const file = tree(made, [0, 0, 0], "", "");
  const roots = joints.filter((j) => j.on < 0);
  // Bones must have something in common to hang on.
  let above = "";
  if (roots.length > 1) for (above = "skeleton"; file.some((p) => p.name === above) || bones[above]; ) above += "_";
  const children = new Map<number, number[]>();
  joints.forEach(({ on }, i) => {
    if (!children.has(on)) children.set(on, []);
    children.get(on)!.push(i);
  });
  const grow = (k: number, path: string, from: Point, rest: Turn): Part => {
    const j = joints[k]!;
    const ownParts = rigid.get(k) ?? [];
    const nameOf = calledOn(ownParts);
    went.set(`\0${j.name}`, path + j.name);
    return {
      name: j.name,
      place: put(j.from, j.rest, from, rest),
      parts: [
        ...(children.get(k) ?? []).map((i) => grow(i, `${path}${j.name}.`, j.from, j.rest)),
        ...ownParts.map((p) => {
          const own = nameOf(p);
          return place(p, j.from, own, `${path}${j.name}.${own}`, j.rest);
        }),
        ...carried(k, j.from, j.rest, path + j.name),
      ],
    };
  };
  const rig = joints.flatMap((j, k) => (j.on < 0 ? [grow(k, above ? `${above}.` : "", [0, 0, 0], STILL)] : []));
  file.push(...(above ? [{ name: above, parts: rig }] : rig));

  const out = new Moving(
    made, file,
    [...held.values()].some((h) => h.weights) ? [{ name: "skeleton", bones: joints.map((j) => went.get(`\0${j.name}`)!) }] : [],
    script.map(({ name, moves, does }) => written(name, moves, does, (t) => went.get(t.bone ? `\0${t.path}` : t.path)!)),
    notes,
  );
  out.went = went;
  if (fresh) keepClips(out, fresh, requested);
  const eyes = [...shapes].flatMap(([path, x]) => {
    const { eye, morphs } = unpacked(x);
    if (!eye || !morphs.has("lookLeft")) return [];
    if (held.get(path)?.weights && script.some((c) => c.moves.look !== undefined)) throw new Error(`moving: ${path} has an eye and bends with several bones, so it can't look at anything. Hold it to one: ${path.split(".").pop()}.follow("Head").`);
    const [x0, y0, z0] = x.origin;
    return [eyesOf(path, went.get(path)!, { mesh: shape(path, [x0, y0, z0]).shape!.mesh } as Shape, [...morphs.keys()], eye)];
  });
  for (const { name, moves } of script) {
    if (moves.look === undefined) continue;
    if (!eyes.length) throw new Error(`moving: the clip ${name} has a look, and the model has no eyes to look with. Make them with eye(0.04, { apart: 0.12 }).`);
    aimed(out, name, aims(name, moves.look), moves.seconds ?? 0, eyes, (to) => {
      const joint = joints.find((j) => j.name === to);
      if (joint) return { node: went.get(`\0${to}`)!, at: joint.from.map((x, a) => (x + joint.to[a]!) / 2) as unknown as Point };
      const part = [...shapes.keys()].filter((p) => (p === to || p.endsWith(`.${to}`)) && !held.get(p)?.weights);
      if (part.length !== 1) throw new Error(`moving: in the clip ${name} the eyes look at "${to}", which is no bone and no part that is held to one. ${joints.length ? `The bones are ${list(joints.map((j) => j.name))}. ` : ""}The parts are ${list(shapes.keys())}. A place is [x, y, z].`);
      return { node: went.get(part[0]!)!, at: shapes.get(part[0]!)!.middle };
    });
  }
  out.loose = [loose].flat();
  for (const name of out.loose) if (!shapes.has(name) && !groups.has(name)) throw new Error(`moving: loose names "${name}", which is no part. The parts are ${list([...shapes.keys(), ...groups])}.`);
  for (const { name, moves } of script) {
    if (moves.air === true) out.air.add(name);
    const tucks = tucked(moves.tucks);
    if (!tucks) continue;
    for (const t of tucks) if (!joints.some((j) => j.name === t) && !shapes.has(t) && !groups.has(t)) throw new Error(`moving: tucks in the clip ${name} names "${t}", which is no part${joints.length ? ` and no bone. The bones are ${list(joints.map((j) => j.name))}` : ""}. The parts are ${list([...shapes.keys(), ...groups])}.`);
    out.tucks.set(name, tucks);
  }
  sound(out, joints, worn(shapes, held, joints), [{ says: unnatural }, ...Object.entries(clips).map(([clip, c]) => ({ clip, says: c.unnatural }))]);
  uncover(out);
  return out;
}

/** Local keys only mean the same thing in the same frame. Keep an entire take or say why it went,
 * so an expression never plays without the gesture it belonged to. */
function keepClips(out: Moving, fresh: ReturnType<typeof rebind>, requested: Record<string, Moves | null>) {
  const { file, targets, names, parent } = fresh;
  const { json, stands, numbers } = file;
  const rest = out.places();
  const parts = new Map<string, Part>();
  function visit(list: Part[], above: string) {
    for (const part of list) {
      parts.set(above + part.name, part);
      visit(part.parts, above + part.name + ".");
    }
  }
  visit(out.parts, "");
  const same = (a: Matrix, b: Matrix) => a.every((v, k) => Math.abs(v - b[k]!) < 1e-5);
  const mapped = (track: Track) => {
    const at = Number(track.part);
    const name = json.nodes[at]?.name;
    const key = names.get(at);
    if (track.what === "morphs" && key) {
      const path = out.went.get(key);
      const keys = targets.get(at);
      const next = path && parts.get(path)?.morphs;
      if (!keys || !next || keys.length !== next.length || keys.some((k, i) => k !== next[i])) return;
      if (file.morphed(at).some((v) => v)) return;
      return path;
    }
    const path = out.went.get(key ?? `\0${name}`);
    if (!path || !stands[at] || !same(stands[at]!, rest.get(path)!)) return;
    const above = parent.get(at);
    const before = above === undefined ? NOWHERE : stands[above]!;
    const after = path.includes(".") ? rest.get(path.slice(0, path.lastIndexOf("."))) : NOWHERE;
    if (after && same(before, after) && !parts.get(path)?.skeleton) return path;
  };
  const kept = new Set<Track>();
  const clips = clipsOf(json, numbers, String);
  for (const [name, clip] of Object.entries(requested)) if (clip === null && !clips.some((c) => c.name === name))
    throw new Error(`moving: there is no clip "${name}" to remove. Check its name.`);
  for (const clip of clips) {
    if (Object.hasOwn(requested, clip.name)) continue;
    if (out.clips.some((c) => c.name === clip.name)) throw new Error(`moving: several clips are called "${clip.name}". Give them different names first.`);
    const paths = clip.tracks.map(mapped);
    const lost = paths.findIndex((p) => !p);
    if (!paths.length || lost >= 0) {
      const at = Number(clip.tracks[lost]?.part);
      out.notes.push(`Clip "${clip.name}" no longer fits "${names.get(at) ?? json.nodes[at]?.name ?? "the model"}". Write it in clips for the new bones.`);
      continue;
    }
    clip.tracks.forEach((track, i) => { track.part = paths[i]!; kept.add(track); });
    out.clips.push(clip);
  }
  if (kept.size) out.moment = (track, at) => kept.has(track) ? fileMoment(track, at) : moment(track, at);
}

/** So many moments of all clips together are looked at for what they open. */
const OPENINGS = 12;

/** A finish shaded the model as it was made. What only some pose covers is as light as in the pose that opens it most. */
function uncover(model: Moving): void {
  if (!model.clips.length) return;
  const inside = (parts: Part[]): Part[] => parts.flatMap((p) => [...(p.shape ? [p] : []), ...inside(p.parts)]);
  const each = Math.min(4, Math.max(1, Math.floor(OPENINGS / model.clips.length)));
  const pose = sampling(model);
  const now = reopened(inside(model.still).map((p) => p.shape!), () =>
    model.clips.flatMap(({ name, loop }) => Array.from({ length: each }, (_, k) => inside(pose(name, (model.long(name) * (k + 1)) / (each + (loop ? 1 : 0)))).map((p) => p.shape!))));
  if (!now.size) return;
  for (const p of [...inside(model.still), ...inside(model.parts)])
    p.shape = new Shape({ ...p.shape!.mesh, layers: p.shape!.mesh.layers.map((l) => (l.id === MATERIAL ? { ...l, data: l.data.map((k) => now.get(k) ?? k) } : l)) }, p.shape!.origin);
}

/** Something declared as meant: for which bone, or all of them, and when. */
interface Meant { bone?: string; clip?: string; from: number; to: number; why: string; worst?: Wrong }

/** What a script declares as unnatural on purpose, checked. */
function meant(out: Moving, all: { clip?: string; says?: Unnatural }[]): Meant[] {
  const can = out.body ? measured(out.body) : [];
  return all.flatMap(({ clip, says }): Meant[] => {
    if (says === undefined) return [];
    const where = `moving: unnatural${clip === undefined ? "" : ` in the clip ${clip}`}`;
    const reason = (why: unknown): string => {
      if (typeof why === "string" && why.trim().length > 2) return why.trim();
      throw new Error(`${where} needs a reason in words, what the brief asks for: unnatural: { ${can[0] ?? "Head"}: "a broken neck" }.`);
    };
    const always = { ...(clip !== undefined && { clip }), from: 0, to: Infinity };
    if (!out.body) throw new Error(`${where}: this model has no arms with hands, so nothing in it is measured. Leave it out.`);
    if (typeof says === "string" || !says || typeof says !== "object") return [{ ...always, why: reason(says) }];
    return Object.entries(says).map(([bone, x]) => {
      if (!can.includes(bone)) throw new Error(`${where} names "${bone}", which is not measured. What is: ${list(can)}.`);
      if (typeof x === "string" || !x || typeof x !== "object") return { ...always, bone, why: reason(x) };
      const { from = 0, to = Infinity, why } = x;
      if (clip === undefined && (x.from !== undefined || x.to !== undefined)) throw new Error(`${where}: ${bone} has a from or a to, which are seconds of a clip. Write it in that clip.`);
      if (!(from >= 0 && to > from)) throw new Error(`${where}: ${bone} goes from ${from} to ${to}. Give it seconds, the first one before the second.`);
      return { ...always, bone, from, to, why: reason(why) };
    });
  });
}

/** A hand made with `hand()`, the part it is in, and the bone that holds most of it. */
interface Worn extends Hand { path: string; bone: number }
function worn(shapes: Map<string, Shape>, held: Map<string, { bone: number; weights?: Float64Array }>, joints: Joint[]): Worn[] {
  if (!joints.length) return [];
  return [...shapes].flatMap(([path, s]) =>
    handsIn(s).map(({ points, ...h }) => {
      const { bone, weights } = held.get(path)!;
      if (!weights) return { ...h, path, bone };
      const share = joints.map((_, b) => points.reduce((sum, v) => sum + weights[v * joints.length + b]!, 0));
      return { ...h, path, bone: share.indexOf(Math.max(...share)) };
    }),
  );
}
/** What is wrong with a hand that a bone holds, if anything: the other side's, or the wrong way round. */
function misfit(h: Worn, { name, from, to, palm }: Joint, left: boolean): string | undefined {
  const off = (a: Point, b: Point) => Math.round((acos(Math.min(1, Math.max(-1, dot(unit(a), unit(b))))) * 180) / Math.PI);
  const side = left ? "left" : "right";
  const [way, turn] = [off(h.fingers, plus(to, from, -1)), off(h.palm, palm!)];
  if (h.side !== side) return `is a ${h.side} hand, and ${name} is on the ${side}: its thumb would be on the wrong side`;
  if (way > 40) return `points its fingers ${way}° away from where ${name} goes`;
  if (turn > 40) return `has its palm turned ${turn}° away from the palm of ${name}`;
  return undefined;
}

/** Refuses a body that is bent as no body can be, as it was made or at a moment of a clip, unless the script declares it, and asks for
 * what it can't see. */
function sound(out: Moving, joints: Joint[], hands: Worn[], says: { clip?: string; says?: Unnatural }[]): void {
  out.handed = hands.length > 0;
  joints = joints.map((j) => ({ ...j }));
  // The bone at a hand's wrist is a hand, whatever it is called. How such a bone lies says nothing, the hand itself does.
  const carries = new Set<number>();
  for (const h of hands) {
    const j = joints[h.bone]!;
    if (/hand|wrist/i.test(j.name) || length(plus(j.from, h.wrist, -1)) > h.size / 2) continue;
    carries.add(h.bone);
    [j.to, j.palm] = [plus(j.from, h.fingers, h.size), h.palm];
  }
  // A hand knows its palm, so a bone that doesn't takes it from there.
  for (const h of hands) {
    const j = joints[h.bone]!;
    if (!j.palm && Math.abs(dot(h.palm, unit(plus(j.to, j.from, -1)))) < 0.7) j.palm = h.palm;
  }
  const body = (out.body = anatomy(joints, carries));
  const declared = meant(out, says);
  if (!body) return;
  for (const h of hands) {
    const arm = body.arms.find((a) => a.end === h.bone);
    const j = joints[h.bone]!;
    const side = arm?.left ? "left" : "right";
    const wrong = arm && j.palm && misfit(h, j, arm.left);
    if (!wrong) continue;
    const by = declared.filter((d) => (d.bone === undefined || d.bone === j.name) && d.clip === undefined);
    for (const d of by) d.worst ??= { bone: j.name, by: 1, says: wrong };
    if (!by.length) throw new Error(`moving: the hand in ${h.path} ${wrong}. Write hand(bones, "${j.name}"), which puts it on that bone the right way round, or ${h.side === side ? "turn it as the bone lies" : `make it with hand(size, { side: "${side}" })`}.`);
  }
  const names = joints.map((j) => j.name);
  const blind = body.arms.filter((a) => !joints[a.end]!.palm).map((a) => a.name);
  if (blind.length) out.notes.push(`Nobody can check that ${blind.join(" and ")} ${blind.length > 1 ? "are" : "is"} on the right way round. Say on the bone which way the palm faces as you made it, as in ${blind[0]}: { …, palm: [0, -1, 0] }, or use person().`);
  const worst = new Map<string, Wrong & { clip?: string; at?: number }>();
  const judge = (all: Wrong[], clip?: string, at = 0) => {
    for (const w of all) {
      const by = declared.filter((d) => (d.bone === undefined || d.bone === w.bone) && (d.clip === undefined || (d.clip === clip && at >= d.from - 1e-6 && at <= d.to + 1e-6)));
      for (const d of by) if (w.by > (d.worst?.by ?? 0)) d.worst = w;
      if (!by.length && w.by > (worst.get(w.bone)?.by ?? 0)) worst.set(w.bone, { ...w, ...(clip !== undefined && { clip, at }) });
    }
  };
  judge(broken(body, joints.map(() => NOWHERE)));
  if (!worst.size)
    for (const { name } of out.clips) {
      const long = out.long(name);
      const looks = Math.min(Math.max(Math.ceil(long * RATE), 12), 240);
      for (let k = 0; k <= looks; k++) judge(broken(body, out.bones(names, name, (long * k) / looks)), name, (long * k) / looks);
    }
  if (worst.size) {
    const all = [...worst.values()].sort((a, b) => b.by - a.by);
    throw new Error(`moving: this body is bent as no body can be.\n${all.slice(0, 6).map((w) => `  ${w.bone} ${w.clip !== undefined ? `at ${+w.at!.toFixed(2)} s of ${w.clip}` : "as it was made"} ${w.says}.`).join("\n")}\nMend the pose. Only where the brief itself asks for a body like this, as a horror game may, say so with unnatural, as the guide shows. It is no way past this error: the build lists it for everyone to read.`);
  }
  for (const { bone, clip, from, to, why, worst: w } of declared) {
    const when = clip === undefined ? "always" : from === 0 && to === Infinity ? `in ${clip}` : `in ${clip} from ${from} s${to === Infinity ? " on" : ` to ${to} s`}`;
    if (w) out.meant.push(`${bone ?? "the whole figure"}, ${when}: “${why}”. ${bone ? "It" : `Most of all ${w.bone}, which`} ${w.says.split(/[.:] /)[0]}.`);
    else out.notes.push(`${bone ?? "The whole figure"} is declared unnatural ${when}, “${why}”, but nothing there is. Take the declaration out, or go further.`);
  }
}

/** How bones hold each part: stiffly to one of them, or with weights. Nothing for all of them where there are no bones, and nothing for the
 * parts that `ride` on another part. */
function hold(shapes: Map<string, Shape>, joints: Joint[], notes: string[], ride: Set<string>, surface: boolean): Map<string, { bone: number; weights?: Float64Array }> {
  const out = new Map<string, { bone: number; weights?: Float64Array }>();
  const names = joints.map((j) => j.name);
  const count = joints.length;
  const said = new Map<string, Float64Array>();
  const chained = new Set<string>();
  for (const [path, s] of shapes) {
    if (ride.has(path)) continue;
    const { bones, chains } = unpacked(s);
    const lost = [...bones.keys(), ...[...chains.keys()].flatMap((c) => c.split("\n"))].find((b) => !names.includes(b));
    const part = lost !== undefined && [...shapes.keys()].find((p) => p !== path && (p === lost || p.endsWith(`.${lost}`)));
    if (part) throw new Error(`moving: ${path} follows ${part} with some of its points, or shared with others. ${part} is a part, and only a whole part can hang on it: .follow("${lost}"). Bend it with bones instead.`);
    if (lost !== undefined) throw new Error(`moving: ${path} follows "${lost}", which is no bone and no part. ${count ? `The bones are ${list(names)}. The parts are ${list(shapes.keys())}.` : `Say where it is: moving(parts, { bones: { ${lost}: { from: [x, y, z], to: [x, y, z] } } }).`}`);
    const weights = new Float64Array((s.mesh.co.length / 3) * count);
    for (const [b, data] of bones) for (let v = 0; v < data.length; v++) weights[v * count + names.indexOf(b)] = data[v]!;
    for (const [chain, data] of chains) {
      // In the order of the skeleton, where a bone comes after the one it hangs on.
      const own = joints.flatMap((j, b) => (chain.split("\n").includes(j.name) ? [b] : []));
      const above = (b: number): number => (b < 0 || own.includes(b) ? own.indexOf(b) : above(joints[b]!.on));
      const share = call(op.handOver, own.flatMap((b) => [...joints[b]!.from, ...joints[b]!.to]), [own.length, ...own.map((b) => above(joints[b]!.on))], [{ ...s.mesh, layers: [{ id: 0, on: 0, width: 1, mixes: true, data }] }]).f;
      for (let v = 0; v < data.length; v++) for (const [k, b] of own.entries()) weights[v * count + b]! += data[v]! * share[v * own.length + k]!;
      if (own.length > 1 && data.every((d) => d > 0)) chained.add(path);
    }
    said.set(path, weights);
  }
  if (!count) return out;
  const free = (weights: Float64Array, v: number) => {
    for (let b = 0; b < count; b++) if (weights[v * count + b]! > 0) return false;
    return true;
  };
  const all = join(...shapes.values());
  const n = all.mesh.co.length / 3;
  let near: Float64Array | undefined;
  // Only the bones that bend. One that hangs on a root which doesn't hangs on nothing here.
  const bend = joints.flatMap((j, b) => (j.bends ? [b] : []));
  if (!bend.length) throw new Error("moving: every bone has bends: false, so none can hold the parts. Give it one that bends, or no bones at all.");
  let islands: Int32Array;
  const asked = () => {
    if (near) return near;
    const result = call(surface ? op.bind : op.follow, bend.flatMap((b) => [...joints[b]!.from, ...joints[b]!.to]), [bend.length, ...bend.map((b) => bend.indexOf(joints[b]!.on))], [{ ...all.mesh, layers: [] }]);
    islands = result.i;
    near = result.f;
    return near;
  };
  const heldBy = new Set<number>();
  const size = Math.sqrt(all.size.reduce((sum, x) => sum + x * x, 0));
  let first = 0;
  for (const [path, s] of shapes) {
    const verts = s.mesh.co.length / 3;
    if (ride.has(path)) {
      first += verts;
      continue;
    }
    const weights = said.get(path)!;
    const alone: number[] = [];
    const check: string[] = [];
    // A point can name the bone for a whole loose piece. Never spread a pin onto a bending
    // surface, or override two different instructions on the same piece.
    const pins = new Map<number, number>();
    if (surface && weights.some((w) => w > 0) && weights.some((_, i) => i % count === 0 && free(weights, i / count))) {
      asked();
      for (let v = 0; v < verts; v++) {
        const piece = islands![first + v]!;
        if (piece === -1) continue;
        for (let b = 0; b < count; b++) if (weights[v * count + b]! > 0)
          pins.set(piece, (pins.get(piece) ?? b) === b ? b : -1);
      }
    }
    for (let v = 0; v < verts; v++) {
      if (!free(weights, v)) continue;
      alone.push(v);
      const at = first + v;
      const far = asked()[n * bend.length + at]!;
      const piece = surface ? islands![at]! : -1;
      const pin = pins.get(piece);
      if (pin !== undefined && pin >= 0) {
        weights[v * count + pin] = 1;
        continue;
      }
      let bone = bend[0]!;
      for (const [k, b] of bend.entries()) {
        weights[v * count + b] = asked()[at * bend.length + k]!;
        if (weights[v * count + b]! > weights[v * count + bone]!) bone = b;
      }
      if (piece === -2 - at && bend.length > 1) {
        const p = s.mesh.co.slice(3 * v, 3 * v + 3).map((x) => +x.toFixed(3));
        check.push(`[${p.join(", ")}] on ${names[bone]}`);
      }
      if (bend.length > 1 && far > size * 0.4)
        throw new Error(`moving: ${path} reaches ${+far.toPrecision(2)} m away from every bone, so none can bend it well. Hold it to one, as in ${path.split(".").pop()}.follow("${names[bone]}"), or put a bone inside it.`);
    }
    first += verts;
    // Shares, whatever they were given in.
    for (let v = 0; v < verts; v++) {
      let sum = 0;
      for (let b = 0; b < count; b++) sum += weights[v * count + b]!;
      for (let b = 0; b < count; b++) weights[v * count + b]! /= sum;
    }
    const used = new Set<number>();
    const main = new Uint16Array(verts);
    let shared = false;
    for (let v = 0; v < verts; v++)
      for (let b = 0; b < count; b++) {
        const w = weights[v * count + b]!;
        if (w > 0) used.add(b);
        if (w > weights[v * count + main[v]!]!) main[v] = b;
      }
    const loose = chained.has(path) ? [...main.keys()] : alone;
    for (const v of loose) shared ||= weights[v * count + main[v]!]! < 0.95;
    // A rigid assembly often includes screws and trim closer to the next hinge. Use its name
    // only to settle a split between rigid pieces, never to override skin or a scripted weight.
    if (surface && alone.length === verts && used.size > 1 && weights.every((w) => w === 0 || w === 1)) {
      const match = [...used].filter((b) => names[b]!.toLowerCase() === path.toLowerCase());
      if (match.length === 1) {
        heldBy.add(match[0]!);
        out.set(path, { bone: match[0]! });
        continue;
      }
    }
    if (check.length) notes.push(`${path} has ${check.length} loose ${check.length === 1 ? "piece" : "pieces"} beyond the bones. Check ${check.slice(0, 3).join(", ")}. Put a bone inside or use .follow("bone") on the piece.`);
    if (used.size > 1 && loose.length === verts && !shared) {
      const { starts, corners } = s.mesh;
      const torn = new Set<number>();
      for (let f = 0; f + 1 < starts.length; f++) for (let c = starts[f]! + 1; c < starts[f + 1]!; c++) if (main[corners[c]!] !== main[corners[c - 1]!]) torn.add(Math.max(main[corners[c]!]!, main[corners[c - 1]!]!));
      if (torn.size) notes.push(`${path} can't bend well at ${list([...torn].map((b) => names[b]!))}: it has no points around that joint. Build it with more rings there, as from tube([hip, knee, foot], radius) with a few points near the knee.`);
    }
    for (const b of used) heldBy.add(b);
    out.set(path, used.size === 1 && !(surface && alone.length) ? { bone: [...used][0]! } : { bone: -1, weights });
  }
  if (surface) {
    const missed = bend.filter((b) => !heldBy.has(b)).map((b) => names[b]!);
    if (missed.length) notes.push(`${list(missed)} ${missed.length === 1 ? "holds" : "hold"} no points of ${list(shapes.keys())}. Put each bone inside its part, or give a bone that only carries others bends: false.`);
  }
  return out;
}

/** Something a clip can move. `still` says why it can't be moved, turned or scaled itself. `rest` is how far it stands from what it
 * hangs on, `in` how that rests, and `own` how it rests itself. */
interface Thing { path: string; morphs: string[]; still: "skin" | "group" | undefined; rest: Point; in: Turn; own: Turn; bone?: boolean; local?: { parent: Matrix; scale: Point } }
interface Does { thing: Thing; at: number[]; poses: Pose[] }

/** The names a clip tucks away, or nothing where `tucks` is a part of that name with its keys. */
const tucked = (x: unknown): readonly string[] | undefined => (typeof x === "string" ? [x] : Array.isArray(x) && x.every((t) => typeof t === "string") ? x : undefined);

/** What a clip says, checked: which things it moves, and their keys in order. */
function resolve(clip: string, moves: Moves, things: Map<string, Thing>, joints: Joint[], shapes: Map<string, Shape>): Does[] {
  if (!moves || typeof moves !== "object") throw new Error(`moving: the clip ${clip} is ${JSON.stringify(moves)}. Write ${clip}: { arm: { 0: {}, 0.5: { turn: [0, 0, 60] } } }.`);
  const { seconds, loop = false } = moves;
  if (seconds !== undefined && !(typeof seconds === "number" && seconds > 0 && Number.isFinite(seconds))) throw new Error(`moving: seconds in the clip ${clip} is ${JSON.stringify(seconds)}. Say how long the clip takes, as in seconds: 0.8.`);
  for (const k of ["loop", "ease"]) if (moves[k] !== undefined && typeof moves[k] !== "boolean") throw new Error(`moving: ${k} in the clip ${clip} is ${JSON.stringify(moves[k])}. It must be true or false.`);
  if (typeof moves.speed !== "object" && moves.speed !== undefined && !(typeof moves.speed === "number" && moves.speed >= 0 && Number.isFinite(moves.speed))) throw new Error(`moving: speed in the clip ${clip} is ${JSON.stringify(moves.speed)}. Say how fast it goes over the ground, in metres a second: speed: 3.5.`);
  const joint = new Map(joints.map((j): [string, Thing] => [j.name, { path: j.name, morphs: [], still: undefined, rest: j.on < 0 ? j.from : (j.from.map((x, a) => x - joints[j.on]!.from[a]!) as unknown as Point), in: joints[j.on]?.rest ?? STILL, own: j.rest, bone: true }]));
  const found = new Set<Thing>();
  return [...Object.entries(moves).filter(([k, x]) => !TAKEN.includes(k) && !(k === "speed" && typeof x !== "object") && !(k === "air" && typeof x === "boolean") && !(k === "tucks" && tucked(x)) && !(k === "layer" && typeof x !== "object") && !(k === "extras" && extrasOf(clip, x))), ...Object.entries(framed(clip, moves)), ...Object.entries(felt(clip, moves, things))].map(([name, keys]) => {
    const same = [...things.values()].filter((t) => t.path.endsWith(`.${name}`));
    if (!joint.has(name) && !things.has(name) && same.length > 1) throw new Error(`moving: the clip ${clip} moves "${name}", but ${same.length} parts have that name. Say which: ${list(same.map((t) => `"${t.path}"`))}.`);
    // A part may be named as the bone that moves it. A morph is the part's then, and all else the bone's.
    const both = joint.has(name) && things.get(name);
    const words = both && typeof keys === "object" ? Object.values(keys).flatMap((p) => Object.keys(p ?? {})) : [];
    const thing = both && words.length && words.every((w) => both.morphs.includes(w)) ? both : joint.get(name) ?? things.get(name) ?? same[0];
    if (!thing) throw new Error(`moving: the clip ${clip} moves "${name}", which is no part${joints.length ? " and no bone" : ""}. ${joints.length ? `The bones are ${list(joint.keys())}. ` : ""}The parts are ${list(things.keys())}.`);
    if (found.has(thing)) throw new Error(`moving: the clip ${clip} moves ${thing.path} twice, under two names. Put its keys together.`);
    found.add(thing);
    if (!keys || typeof keys !== "object") throw new Error(`moving: ${name} in the clip ${clip} is ${JSON.stringify(keys)}. Give it seconds and poses, as in ${name}: { 0: {}, 0.5: { turn: [0, 0, 60] } }.`);
    if (Array.isArray(keys) && seconds === undefined) throw new Error(`moving: ${name} in the clip ${clip} is a list of poses, spread evenly over the clip. Say how long that takes: ${clip}: { seconds: 0.8, ${name}: [ … ] }. Or give each its second: { 0: {}, 0.4: { turn: [0, 0, 60] } }.`);
    if (Array.isArray(keys) && keys.length < 2) throw new Error(`moving: ${name} in the clip ${clip} is a list of ${keys.length ? "one pose" : "no poses"}. Give it two or more.`);
    const wrong = Object.keys(keys).find((k) => !(Number(k) >= 0) || !Number.isFinite(Number(k)));
    if (wrong !== undefined) throw new Error(`moving: ${name} in the clip ${clip} has "${wrong}" where a time in seconds belongs. Write ${name}: { 0: {}, 0.5: { turn: [0, 0, 60] } }.`);
    const pairs = Array.isArray(keys)
      ? [...keys, ...(loop ? [keys[0]] : [])].map((p, k, all) => [k === all.length - 1 ? seconds! : (seconds! * k) / (all.length - 1), p as Pose] as const) // the last one exactly at the end
      : Object.entries(keys as Keys).map(([t, p]) => [Number(t), p] as const);
    if (!pairs.length) throw new Error(`moving: ${name} in the clip ${clip} has no keys. Give it some, or leave it out.`);
    pairs.sort((a, b) => a[0] - b[0]);
    const at = pairs.map(([t]) => t);
    if (at.some((t, k) => !Number.isFinite(Math.fround(t)) || (k && Math.fround(t) <= Math.fround(at[k - 1]!))))
      throw new Error(`moving: give ${name} in the clip ${clip} different seconds. The file holds each time as a 32-bit number. Move the keys further apart.`);
    const poses = pairs.map(([, p]) => p);
    poses.forEach((pose, i) => {
      const where = `${name} at ${at[i]} s in the clip ${clip}`;
      if (!pose || typeof pose !== "object") throw new Error(`moving: ${where} is ${JSON.stringify(pose)}. Write a pose, such as { turn: [0, 0, 60] }, or {} for how it was made.`);
      for (const [word, x] of Object.entries(pose)) {
        if (x === undefined) continue;
        if (word in REST) {
          if (word === "turn" && Array.isArray(x) && x.length && x.every(Array.isArray)) x.forEach((t, k) => t.length === 4 && t.every(Number.isFinite) ? t : three(`moving: turn ${k + 1} of ${where}`, t));
          else if (word !== "scale" || typeof x !== "number") three(`moving: ${word} of ${where}`, x);
          else if (!Number.isFinite(x)) throw new Error(`moving: scale of ${where} is ${x}. It must be a number.`);
          if (thing.still === "skin") throw new Error(`moving: ${name} bends with the bones, so the clip ${clip} can't ${word} it. Move a bone, or hold it to one with ${name.split(".").pop()}.follow("${joints[0]?.name ?? "Head"}") and move it from there.`);
          if (thing.still === "group") throw new Error(`moving: ${name} has parts that bones hold, so the clip ${clip} can't ${word} it. Move a bone instead.`);
        } else if (!thing.morphs.includes(word))
          throw new Error(`moving: ${where} has "${word}". A pose has move, turn and scale${thing.morphs.length ? `, and this part's morphs: ${list(thing.morphs)}` : shapes.has(thing.path) ? `, or a morph, which this part would get from ${name}.morph("${word}", (p) => …)` : ""}.`);
        else if (typeof x !== "number" || !Number.isFinite(x)) throw new Error(`moving: ${word} of ${where} is ${JSON.stringify(x)}. A morph is an amount, 0 for off and 1 for on.`);
      }
    });
    return { thing, at, poses: plain(poses) };
  });
}

/** What the `mood` of a clip says, for each part that has any of its morphs. */
function felt(clip: string, { mood }: Moves, things: Map<string, Thing>): { [part: string]: Keys | readonly Pose[] } {
  if (mood === undefined) return {};
  if (!mood || typeof mood !== "object" || !Object.keys(mood).length || Object.entries(mood).some(([t, p]) =>
    !t.trim() || !Number.isFinite(Number(t)) || Number(t) < 0 || !p || typeof p !== "object" || Array.isArray(p)))
    throw new Error(`moving: mood in the clip ${clip} is ${JSON.stringify(mood)}. Give it seconds and morphs: mood: { 0: {}, 0.4: { happy: 1 } }.`);
  const all = [...things.values()].filter((t) => t.morphs.length);
  const words = [...new Set(Object.values(mood).flatMap((p: Pose) => Object.keys(p ?? {})))];
  const known = new Set(all.flatMap((t) => t.morphs));
  const wrong = words.find((w) => !known.has(w));
  if (wrong !== undefined) throw new Error(`moving: mood in the clip ${clip} has "${wrong}", which is a morph of no part. ${known.size ? `The morphs are ${list(known)}.` : "This model has no morphs."}`);
  const only = (t: Thing, p: Pose) => Object.fromEntries(Object.entries(p ?? {}).filter(([w]) => t.morphs.includes(w)));
  return Object.fromEntries(all.filter((t) => words.some((w) => t.morphs.includes(w))).map((t) =>
    [t.path, Array.isArray(mood) ? mood.map((p) => only(t, p)) : Object.fromEntries(Object.entries(mood).map(([at, p]) => [at, only(t, p)]))]));
}

/** What the function `pose` of a clip says at every moment, as lists. */
function framed(clip: string, { pose, seconds, loop }: Moves): { [thing: string]: Pose[] } {
  if (pose === undefined) return {};
  if (typeof pose !== "function") throw new Error(`moving: pose in the clip ${clip} is ${JSON.stringify(pose)}. It is a function of the moment, from 0 to 1, that gives all poses then: pose: (t) => ({ arm: { turn: [0, 0, 60 * t] } }).`);
  if (seconds === undefined) throw new Error(`moving: the clip ${clip} has a pose for each moment, but not how long it takes. Add seconds: 1.`);
  const count = Math.max(2, Math.ceil(seconds * RATE - 1e-9));
  if (count > 1e6) throw new Error(`moving: the clip ${clip} needs ${count} poses. Give it a shorter time or write individual keys.`);
  const moments = Array.from({ length: loop ? count : count + 1 }, (_, k) => {
    const all = pose(k / count);
    if (!all || typeof all !== "object") throw new Error(`moving: pose in the clip ${clip} gives ${JSON.stringify(all)} at ${k / count}. It must give poses by name: { arm: { turn: [0, 0, 60] } }.`);
    return all;
  });
  const names = [...new Set(moments.flatMap((all) => Object.keys(all)))];
  return Object.fromEntries(names.map((name) => [name, moments.map((all) => all[name] ?? {})]));
}

/** Turns that come as a list, as one turn each: of the ways to say it, the one nearest to the moment before, so nothing spins round. */
function plain(poses: Pose[]): Pose[] {
  let before: Point = [0, 0, 0];
  return poses.map((pose) => {
    if (!pose.turn) return pose;
    before = typeof pose.turn[0] === "number" ? (pose.turn as Point) : degrees(composed(pose.turn), before);
    return { ...pose, turn: before };
  });
}

/** A clip as tracks. */
function written(name: string, moves: Moves, does: Does[], went: (t: Thing) => string): Clip {
  const { loop = false, ease = true } = moves;
  const end = Math.max(moves.seconds ?? 0, ...does.flatMap((d) => d.at));
  const tracks: Track[] = [];
  for (const { thing, at: keys, poses } of does) {
    const at = [...keys];
    const all = [...poses];
    if (loop && at[0]! > 0) at.unshift(0), all.unshift(all[0]!);
    if (loop && at[at.length - 1]! < end) at.push(end), all.push(all[all.length - 1]!);
    const last = at.length - 1;
    // One row of keys for each number.
    const row = (f: (p: Pose) => number, whole = 0) => {
      const values = all.map(f);
      const gap = values[last]! - values[0]!;
      if (loop && Math.abs(whole ? gap - whole * Math.round(gap / whole) : gap) > 1e-6)
        throw new Error(`moving: the clip ${name} loops, but ${thing.path} ends in another pose than it starts in. Give ${thing.path} at ${end} s the pose it has at 0.`);
      const steep = ease ? slopes(at, values, loop) : undefined;
      return { flat: values.every((v) => v === values[0]), at: (t: number) => along(at, values, t, steep) };
    };
    const three = (word: "move" | "turn" | "scale") =>
      [0, 1, 2].map((a) => row((p) => { const x = (p[word] ?? REST[word]) as number | Point; return typeof x === "number" ? x : x[a]!; }, word === "turn" ? 360 : 0));
    // Every key, and enough moments between them.
    const moments = (curved: boolean): number[] => {
      if (!curved) return at;
      if ((at[last]! - at[0]!) * RATE > 1e6 || !Number.isSafeInteger(Math.floor(at[last]! * RATE)))
        throw new Error(`moving: the clip ${name} takes too many samples at ${RATE} a second. Give it a shorter time.`);
      const out = [...at];
      for (let i = Math.floor(at[0]! * RATE) + 1; i / RATE < at[last]!; i++) if (at.every((t) => Math.abs(t - i / RATE) > 0.2 / RATE)) out.push(i / RATE);
      return out.sort((a, b) => a - b);
    };
    const track = (what: Track["what"], rows: { flat: boolean; at: (t: number) => number }[], curved: boolean, rest: (x: number[]) => boolean, make: (x: number[]) => readonly number[]) => {
      if (rows.every((r) => r.flat)) {
        const x = rows.map((r) => r.at(0));
        if (rest(x)) return;
        const times = end ? [0, end] : [0];
        tracks.push({ part: went(thing), what, times, values: times.flatMap(() => [...make(x)]), hold: true });
        return;
      }
      const times = moments(curved);
      const values = times.map((t) => make(rows.map((r) => r.at(t))));
      // The short way from one moment to the next.
      if (what === "turn") for (let i = 1; i < values.length; i++) if (values[i]!.reduce((n, x, k) => n + x * values[i - 1]![k]!, 0) < 0) values[i] = values[i]!.map((x) => -x);
      tracks.push({ part: went(thing), what, times, values: values.flat() });
    };
    if (!thing.still) {
      const out = undo(thing.in);
      track("at", three("move"), ease, (x) => x.every((v) => v === 0), (x) => {
        if (!thing.local) return spun(out, x.map((v, a) => v + thing.rest[a]!) as unknown as Point);
        const way = back(thing.local.parent);
        if (!way) throw new Error(`moving: the parent of "${thing.path}" is scaled to nothing. Give it a scale before moving it.`);
        return thing.rest.map((v, r) => v + way[r * 4]! * x[0]! + way[r * 4 + 1]! * x[1]! + way[r * 4 + 2]! * x[2]!);
      });
      track("turn", three("turn"), true, (x) => x.every((v) => v === 0), (x) => after(after(out, turned(x as unknown as Point)), thing.own));
      track("scale", three("scale"), ease, (x) => x.every((v) => v === 1), (x) => thing.local ? x.map((v, a) => v * thing.local!.scale[a]!) : spun(undo(thing.own), x as unknown as Point).map(Math.abs));
    }
    if (thing.morphs.length) track("morphs", thing.morphs.map((m) => row((p) => (p[m] as number | undefined) ?? 0)), ease, (x) => x.every((v) => v === 0), (x) => x);
  }
  // A file ends at its last key. Keep a final pause without changing the easing before it.
  if (tracks.length && tracks.every((t) => t.times[t.times.length - 1]! < end)) {
    const t = tracks[0]!;
    const values = Array.from(t.values);
    t.values = values.concat(values.slice(-values.length / t.times.length));
    t.times = [...Array.from(t.times), end];
  }
  if (!tracks.length && moves.look === undefined) throw new Error(`moving: the clip ${name} moves nothing: every pose in it is how the model was made.`);
  return { name, loop, ...(typeof moves.speed === "number" && { speed: moves.speed }), ...(typeof moves.layer === "string" && { layer: moves.layer }), ...((extras) => extras && { extras })(extrasOf(name, moves.extras)), tracks };
}

/** The `extras` of a clip, checked. Nothing if that is the name of a part, whose keys are poses. */
function extrasOf(clip: string, x: unknown): Extras | undefined {
  if (x === undefined) return undefined;
  const all = x && typeof x === "object" && !Array.isArray(x) ? Object.entries(x) : undefined;
  if (all?.length && all.every(([k, v]) => Number(k) >= 0 && v && typeof v === "object")) return undefined;
  const wrong = all?.find(([k, v]) => ["loop", "speed", "layer"].includes(k) || !(typeof v === "string" || typeof v === "boolean" || (Array.isArray(v) ? v : [v]).every(Number.isFinite)));
  if (!all || wrong) throw new Error(`moving: extras in the clip ${clip} ${wrong ? `has ${wrong[0]}: ${JSON.stringify(wrong[1])}` : `is ${JSON.stringify(x)}`}. It holds words of your own with numbers, lists of numbers, texts, true or false: extras: { throws: 0.36 }. What loop, speed and layer say stands beside it.`);
  return x as Extras;
}

/** Which layer each bone is in: that of the nearest one above it where a layer begins, or its own. */
function shared(layers: { [name: string]: string }, joints: Joint[]): Map<string, string | undefined> {
  const begins = new Map<string, string>();
  for (const [layer, bone] of Object.entries(layers)) {
    if (!joints.some((j) => j.name === bone)) throw new Error(`moving: the layer ${layer} begins at ${JSON.stringify(bone)}, which is no bone.${joints.length ? ` The bones are ${list(joints.map((j) => j.name))}.` : " This model has none."}`);
    if (begins.has(bone)) throw new Error(`moving: the layers ${begins.get(bone)} and ${layer} both begin at ${bone}. Each needs a bone of its own.`);
    begins.set(bone, layer);
  }
  const out = new Map<string, string | undefined>();
  if (begins.size) for (const j of joints) out.set(j.name, begins.get(j.name) ?? (j.on < 0 ? undefined : out.get(joints[j.on]!.name)));
  return out;
}

/** What a clip does, checked against its layer: it moves no bone of another one. */
function within(clip: string, { layer }: Moves, layered: Map<string, string | undefined>, does: Does[]): Does[] {
  if (typeof layer !== "string") return does;
  const all = new Set([...layered.values()].filter((l) => l !== undefined));
  if (!all.has(layer)) throw new Error(`moving: the clip ${clip} is for the layer "${layer}", ${all.size ? `which is none. The layers are ${list(all as Set<string>)}.` : "and there are no layers. Say which bone each begins at: moving(parts, { bones, layers: { legs: \"Hips\", arms: \"Spine\" }, clips })."}`);
  const other = does.find((d) => d.thing.bone && layered.get(d.thing.path) !== layer);
  if (other) {
    const its = layered.get(other.thing.path);
    throw new Error(`moving: the clip ${clip} is for the layer ${layer}, and ${other.thing.path} is in ${its === undefined ? "none" : its}. Leave ${other.thing.path} out of it, or leave out the layer for a clip that moves the whole body.`);
  }
  return does;
}
