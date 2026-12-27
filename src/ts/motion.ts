import { along, slopes } from "./ease.ts";
import type { Part, Place } from "./glb.ts";
import { call, maths, MORPH, op, WEIGHT, type Layer } from "./kernel.ts";
import { back, NOWHERE, placed, times, type Clip, type Matrix, type Skeleton, type Track } from "./rig.ts";
import { carried, join, Shape, type Point } from "./shape.ts";
import type { Parts } from "./finish.ts";

/** A bone goes from one place to another and turns around the first. `on` is the bone it hangs on. */
export interface Bone {
  /** Left out, it starts where the bone it hangs on ends. */
  from?: Point;
  /** Left out, it ends where the first bone that hangs on it starts. */
  to?: Point;
  on?: string;
}
/** What a part or a bone does at one moment, away from how it was made: moved by metres, turned by degrees around x, y and z,
 * and scaled. Any other word is a morph of the part, from 0 to 1. */
export interface Pose {
  move?: Point;
  turn?: Point;
  scale?: number | Point;
  [morph: string]: number | Point | undefined;
}
/** Seconds, and the pose at each. */
export type Keys = { [seconds: number]: Pose };
/** A list is spread evenly over the `seconds` of the clip. In one that loops, the first pose follows the last. */
export type Moves = { [thing: string]: Keys | readonly Pose[] | boolean | number | undefined; loop?: boolean; ease?: boolean; seconds?: number };

const sin = maths("sin");
const cos = maths("cos");
const RAD = Math.PI / 180;
/** Moments in a second at which a curve is written down. */
const RATE = 30;
/** Words with a meaning of their own, so nothing that moves can have them as its name. */
const TAKEN = ["loop", "ease", "seconds"];
const REST = { move: [0, 0, 0], turn: [0, 0, 0], scale: [1, 1, 1] } as const;

/** A model that moves. */
export class Moving {
  /** The model as it was made, in place. */
  readonly still: Part[];
  /** The same for a file: parts in places of their own, and the bones. */
  readonly parts: Part[];
  readonly skeletons: Skeleton[];
  readonly clips: Clip[];
  /** What is probably not meant. */
  readonly notes: string[];
  constructor(still: Part[], parts: Part[], skeletons: Skeleton[], clips: Clip[], notes: string[]) {
    this.still = still;
    this.parts = parts;
    this.skeletons = skeletons;
    this.clips = clips;
    this.notes = notes;
  }

  /** How long a clip takes, in seconds. */
  long(clip: string): number {
    return Math.max(...this.#clip(clip).tracks.map((t) => t.times[t.times.length - 1]!));
  }
  #clip(name: string): Clip {
    const found = this.clips.find((c) => c.name === name);
    if (!found) throw new Error(`There is no clip named ${name}. ${this.clips.length ? `The clips are ${this.clips.map((c) => c.name).join(", ")}.` : "The model has none."}`);
    return found;
  }

  /** The model as it stands at a moment of a clip. */
  at(clip: string, seconds: number): Part[] {
    const now = new Map<string, Partial<Record<Track["what"], number[]>>>();
    for (const t of this.#clip(clip).tracks) now.set(t.part, { ...now.get(t.part), [t.what]: moment(t, seconds) });
    const stands = new Map<string, Matrix>();
    const seen = new Map<string, Shape>();
    const bent: { part: Part; path: string }[] = [];
    const walk = (part: Part, path: string, above: Matrix): void => {
      const { at, turn, scale } = now.get(path) ?? {};
      const here = times(above, placed({ ...part.place, ...(at && { at: at as unknown as Point }), ...(turn && { turn: turn as unknown as NonNullable<Place["turn"]> }), ...(scale && { scale: scale as unknown as Point }) }));
      stands.set(path, here);
      if (part.skeleton) bent.push({ part, path });
      else if (part.shape) seen.set(path, grown(part, now.get(path)?.morphs).matrix(here));
      for (const p of part.parts) walk(p, `${path}.${p.name}`, here);
    };
    for (const p of this.parts) walk(p, p.name, NOWHERE);
    const rest = new Map<string, Matrix>();
    const lie = (part: Part, path: string, above: Matrix): void => {
      const here = times(above, placed(part.place ?? {}));
      rest.set(path, here);
      for (const p of part.parts) lie(p, `${path}.${p.name}`, here);
    };
    for (const p of this.parts) lie(p, p.name, NOWHERE);
    for (const { part, path } of bent) {
      const moves = this.skeletons.find((s) => s.name === part.skeleton)!.bones.map((b) => times(stands.get(b)!, back(rest.get(b)!)!));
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

/** What a track says at a moment. */
function moment(t: Track, seconds: number): number[] {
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

interface Joint { name: string; from: Point; to: Point; on: number }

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
    const odd = Object.keys(bone).find((k) => !["from", "to", "on"].includes(k));
    if (odd) throw new Error(`moving: the bone ${name} has "${odd}". A bone has from, to and on.`);
    if (bone.on !== undefined && !(bone.on in bones)) throw new Error(`moving: the bone ${name} hangs on "${bone.on}", which is no bone. The bones are ${list(Object.keys(bones))}.`);
    const on = bone.on === undefined ? -1 : add(bone.on, [...trail, name]);
    const from = bone.from ?? out[on]?.to;
    if (!from) throw new Error(`moving: the bone ${name} hangs on nothing, so it needs a place to start: from: [x, y, z].`);
    const to = bone.to ?? entries.find(([, b]) => b?.on === name && b.from)?.[1].from;
    if (!to) throw new Error(`moving: where does the bone ${name} end? Give it to: [x, y, z].`);
    return out.push({ name, from: three(`moving: from of the bone ${name}`, from), to: three(`moving: to of the bone ${name}`, to), on }) - 1;
  };
  for (const [name] of entries) add(name, []);
  return out;
}

/** What a shape carries for bones and morphs, by name, and the shape without it. */
function unpacked(shape: Shape): { bare: Layer[]; bones: Map<string, Float64Array>; morphs: Map<string, Float64Array> } {
  const [bones, morphs, bare] = [new Map<string, Float64Array>(), new Map<string, Float64Array>(), [] as Layer[]];
  for (const l of shape.mesh.layers) {
    const c = carried(l.id);
    if (!c) bare.push(l);
    else (c.kind === "bone" ? bones : morphs).set(c.name, l.data);
  }
  return { bare, bones, morphs };
}

/**
 * Makes a model move: `moving({ body, arm }, { clips: { wave: { loop: true, arm: { 0: {}, 0.4: { turn: [0, 0, 60] }, 0.8: {} } } } })`.
 * A clip says for a part or a bone what it does at each second. With `bones`, parts bend: every point follows the bones near it,
 * unless its shape says otherwise with `follow`.
 */
export function moving(model: Shape | Parts, { bones = {}, clips = {} }: { bones?: { [name: string]: Bone }; clips?: { [name: string]: Moves } } = {}): Moving {
  if (!(model instanceof Shape) && (!model || typeof model !== "object")) throw new Error("moving: give it the parts first, as in moving({ body, arm }, { clips }).");
  const parts: Parts = model instanceof Shape ? { model } : model;
  const joints = skeleton(bones);
  const notes: string[] = [];

  // Every part by its path, such as `left.hand`.
  const shapes = new Map<string, Shape>();
  const groups = new Set<string>();
  const still = (from: Parts, above: string): Part[] =>
    Object.entries(from).map(([name, x]) => {
      const path = above + name;
      if (TAKEN.includes(name)) throw new Error(`moving: a part can't be named "${name}", because a clip has its own ${name}. Give it another name.`);
      if (x instanceof Shape) {
        shapes.set(path, x);
        return { name, shape: new Shape({ ...x.mesh, layers: unpacked(x).bare }, x.origin), parts: [] };
      }
      if (!x || typeof x !== "object") throw new Error(`moving: ${path} is ${JSON.stringify(x)}, not a shape.`);
      groups.add(path);
      return { name, parts: still(x, `${path}.`) };
    });
  const made = still(parts, "");
  if (!shapes.size) throw new Error("moving: there is no shape in this model.");

  const held = hold(shapes, joints, notes);
  const things = new Map<string, Thing>();
  for (const [path, x] of shapes) things.set(path, { path, morphs: [...unpacked(x).morphs.keys()], still: held.get(path)?.weights ? "skin" : undefined, rest: [0, 0, 0] });
  for (const path of groups) things.set(path, { path, morphs: [], still: [...held.keys()].some((p) => p.startsWith(`${path}.`)) ? "group" : undefined, rest: [0, 0, 0] });

  const script = Object.entries(clips).map(([name, moves]) => ({ name, moves, does: resolve(name, moves, things, joints, shapes) }));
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
  const called = (name: string) => (joints.some((j) => j.name === name) ? `${name} mesh` : name);
  const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const went = new Map<string, string>();
  const place = (path: string, above: Point, name: string): Part => {
    const { origin } = shapes.get(path)!;
    things.get(path)!.rest = minus(origin, above);
    return { name, ...shape(path, origin), place: { at: minus(origin, above) }, parts: [] };
  };
  const tree = (from: Part[], above: Point, script: string, file: string): Part[] =>
    from.flatMap((p): Part[] => {
      const path = script + p.name;
      const own = called(p.name);
      const to = file + own;
      if (p.shape) {
        const hung = held.get(path);
        if (hung && !hung.weights) return [];
        went.set(path, to);
        return [hung ? { name: own, ...shape(path, [0, 0, 0]), skeleton: "skeleton", parts: [] } : place(path, above, own)];
      }
      // A group turns where its first part does.
      const first = [...shapes].find(([s]) => s.startsWith(`${path}.`));
      const here = moved.has(path) && first ? first[1].origin : above;
      went.set(path, to);
      things.get(path)!.rest = minus(here, above);
      const inside = tree(p.parts, here, `${path}.`, `${to}.`);
      return inside.length ? [{ name: own, place: { at: minus(here, above) }, parts: inside }] : [];
    });
  const file = tree(made, [0, 0, 0], "", "");
  const roots = joints.filter((j) => j.on < 0);
  // Bones must have something in common to hang on.
  let above = "";
  if (roots.length > 1) for (above = "skeleton"; file.some((p) => p.name === above) || bones[above]; ) above += "_";
  const grow = (k: number, path: string, from: Point): Part => {
    const j = joints[k]!;
    went.set(`\0${j.name}`, path + j.name);
    return {
      name: j.name,
      place: { at: minus(j.from, from) },
      parts: [
        ...joints.flatMap((c, i) => (c.on === k ? [grow(i, `${path}${j.name}.`, j.from)] : [])),
        ...[...held].filter(([, h]) => !h.weights && h.bone === k).map(([p]) => {
          const name = p.slice(p.lastIndexOf(".") + 1);
          // Two hands may each hold a "sword", and one hand two things of one name.
          const same = [...held].filter(([q, h]) => q !== p && !h.weights && h.bone === k && q.slice(q.lastIndexOf(".") + 1) === name).length;
          const own = same ? p.replaceAll(".", " ") : called(name);
          went.set(p, `${path}${j.name}.${own}`);
          return place(p, j.from, own);
        }),
      ],
    };
  };
  const rig = joints.flatMap((j, k) => (j.on < 0 ? [grow(k, above ? `${above}.` : "", [0, 0, 0])] : []));
  file.push(...(above ? [{ name: above, parts: rig }] : rig));

  const out = new Moving(
    made, file,
    [...held.values()].some((h) => h.weights) ? [{ name: "skeleton", bones: joints.map((j) => went.get(`\0${j.name}`)!) }] : [],
    script.map(({ name, moves, does }) => written(name, moves, does, (t) => went.get(t.bone ? `\0${t.path}` : t.path)!)),
    notes,
  );
  out.went = went;
  return out;
}

/** How bones hold each part: stiffly to one of them, or with weights. Nothing for all of them where there are no bones. */
function hold(shapes: Map<string, Shape>, joints: Joint[], notes: string[]): Map<string, { bone: number; weights?: Float64Array }> {
  const out = new Map<string, { bone: number; weights?: Float64Array }>();
  const names = joints.map((j) => j.name);
  const count = joints.length;
  const said = new Map<string, Float64Array>();
  for (const [path, s] of shapes) {
    const { bones } = unpacked(s);
    const lost = [...bones.keys()].find((b) => !names.includes(b));
    if (lost !== undefined) throw new Error(`moving: ${path} follows "${lost}", which is no bone. ${count ? `The bones are ${list(names)}.` : `Say where it is: moving(parts, { bones: { ${lost}: { from: [x, y, z], to: [x, y, z] } } }).`}`);
    const weights = new Float64Array((s.mesh.co.length / 3) * count);
    for (const [b, data] of bones) for (let v = 0; v < data.length; v++) weights[v * count + names.indexOf(b)] = data[v]!;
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
  const asked = () => (near ??= call(op.follow, joints.flatMap((j) => [...j.from, ...j.to]), [count, ...joints.map((j) => j.on)], [{ ...all.mesh, layers: [] }]).f);
  const size = Math.sqrt(all.size.reduce((sum, x) => sum + x * x, 0));
  let first = 0;
  for (const [path, s] of shapes) {
    const weights = said.get(path)!;
    const verts = s.mesh.co.length / 3;
    const alone: number[] = [];
    for (let v = 0; v < verts; v++) {
      if (!free(weights, v)) continue;
      alone.push(v);
      const at = first + v;
      const far = asked()[n * count + at]!;
      let bone = 0;
      for (let b = 0; b < count; b++) {
        weights[v * count + b] = asked()[at * count + b]!;
        if (weights[v * count + b]! > weights[v * count + bone]!) bone = b;
      }
      if (count > 1 && far > size * 0.4)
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
    for (const v of alone) shared ||= weights[v * count + main[v]!]! < 0.95;
    if (used.size > 1 && alone.length === verts && !shared) {
      const { starts, corners } = s.mesh;
      const torn = new Set<number>();
      for (let f = 0; f + 1 < starts.length; f++) for (let c = starts[f]! + 1; c < starts[f + 1]!; c++) if (main[corners[c]!] !== main[corners[c - 1]!]) torn.add(Math.max(main[corners[c]!]!, main[corners[c - 1]!]!));
      if (torn.size) notes.push(`${path} can't bend well at ${list([...torn].map((b) => names[b]!))}: it has no points around that joint. Build it with more rings there, as from tube([hip, knee, foot], radius) with a few points near the knee.`);
    }
    out.set(path, used.size === 1 ? { bone: [...used][0]! } : { bone: -1, weights });
  }
  return out;
}

/** Something a clip can move. `still` says why it can't be moved, turned or scaled itself. */
interface Thing { path: string; morphs: string[]; still: "skin" | "group" | undefined; rest: Point; bone?: boolean }
interface Does { thing: Thing; at: number[]; poses: Pose[] }

/** What a clip says, checked: which things it moves, and their keys in order. */
function resolve(clip: string, moves: Moves, things: Map<string, Thing>, joints: Joint[], shapes: Map<string, Shape>): Does[] {
  if (!moves || typeof moves !== "object") throw new Error(`moving: the clip ${clip} is ${JSON.stringify(moves)}. Write ${clip}: { arm: { 0: {}, 0.5: { turn: [0, 0, 60] } } }.`);
  const { seconds, loop = false } = moves;
  if (seconds !== undefined && !(typeof seconds === "number" && seconds > 0 && Number.isFinite(seconds))) throw new Error(`moving: seconds in the clip ${clip} is ${JSON.stringify(seconds)}. Say how long the clip takes, as in seconds: 0.8.`);
  for (const k of TAKEN) if (k !== "seconds" && moves[k] !== undefined && typeof moves[k] !== "boolean") throw new Error(`moving: ${k} in the clip ${clip} is ${JSON.stringify(moves[k])}. It must be true or false.`);
  const joint = new Map(joints.map((j): [string, Thing] => [j.name, { path: j.name, morphs: [], still: undefined, rest: j.on < 0 ? j.from : (j.from.map((x, a) => x - joints[j.on]!.from[a]!) as unknown as Point), bone: true }]));
  const found = new Set<Thing>();
  return Object.entries(moves).filter(([k]) => !TAKEN.includes(k)).map(([name, keys]) => {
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
      ? [...keys, ...(loop ? [keys[0]] : [])].map((p, k, all) => [(seconds! * k) / (all.length - 1), p as Pose] as const)
      : Object.entries(keys as Keys).map(([t, p]) => [Number(t), p] as const);
    if (!pairs.length) throw new Error(`moving: ${name} in the clip ${clip} has no keys. Give it some, or leave it out.`);
    pairs.sort((a, b) => a[0] - b[0]);
    const at = pairs.map(([t]) => t);
    const poses = pairs.map(([, p]) => p);
    poses.forEach((pose, i) => {
      const where = `${name} at ${at[i]} s in the clip ${clip}`;
      if (!pose || typeof pose !== "object") throw new Error(`moving: ${where} is ${JSON.stringify(pose)}. Write a pose, such as { turn: [0, 0, 60] }, or {} for how it was made.`);
      for (const [word, x] of Object.entries(pose)) {
        if (x === undefined) continue;
        if (word in REST) {
          if (word !== "scale" || typeof x !== "number") three(`moving: ${word} of ${where}`, x);
          else if (!Number.isFinite(x)) throw new Error(`moving: scale of ${where} is ${x}. It must be a number.`);
          if (thing.still === "skin") throw new Error(`moving: ${name} bends with the bones, so the clip ${clip} can't ${word} it. Move a bone, or hold it to one with ${name.split(".").pop()}.follow("${joints[0]!.name}") and move it from there.`);
          if (thing.still === "group") throw new Error(`moving: ${name} has parts that bones hold, so the clip ${clip} can't ${word} it. Move a bone instead.`);
        } else if (!thing.morphs.includes(word))
          throw new Error(`moving: ${where} has "${word}". A pose has move, turn and scale${thing.morphs.length ? `, and this part's morphs: ${list(thing.morphs)}` : shapes.has(thing.path) ? `, or a morph, which this part would get from ${name}.morph("${word}", (p) => …)` : ""}.`);
        else if (typeof x !== "number" || !Number.isFinite(x)) throw new Error(`moving: ${word} of ${where} is ${JSON.stringify(x)}. A morph is an amount, 0 for off and 1 for on.`);
      }
    });
    return { thing, at, poses };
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
      [0, 1, 2].map((a) => row((p) => { const x = p[word] ?? REST[word]; return typeof x === "number" ? x : x[a]!; }, word === "turn" ? 360 : 0));
    // Every key, and enough moments between them.
    const moments = (curved: boolean): number[] => {
      if (!curved) return at;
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
      track("at", three("move"), ease, (x) => x.every((v) => v === 0), (x) => x.map((v, a) => v + thing.rest[a]!));
      track("turn", three("turn"), true, (x) => x.every((v) => v === 0), turned);
      track("scale", three("scale"), ease, (x) => x.every((v) => v === 1), (x) => x);
    }
    if (thing.morphs.length) track("morphs", thing.morphs.map((m) => row((p) => (p[m] as number | undefined) ?? 0)), ease, (x) => x.every((v) => v === 0), (x) => x);
  }
  if (!tracks.length) throw new Error(`moving: the clip ${name} moves nothing: every pose in it is how the model was made.`);
  return { name, loop, tracks };
}

/** Degrees around x, then y, then z, as a quaternion. */
function turned([x, y, z]: number[]): [number, number, number, number] {
  const [a, b, c] = [(x! * RAD) / 2, (y! * RAD) / 2, (z! * RAD) / 2];
  const [sa, ca, sb, cb, sc, cc] = [sin(a), cos(a), sin(b), cos(b), sin(c), cos(c)];
  return [sa * cb * cc - ca * sb * sc, ca * sb * cc + sa * cb * sc, ca * cb * sc - sa * sb * cc, ca * cb * cc + sa * sb * sc];
}
