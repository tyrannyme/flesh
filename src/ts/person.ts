import type { Bone, Pose } from "./motion.ts";
import type { Point } from "./shape.ts";
import { after, cross, dot, frame, length, plus, spun, STILL, turned, undo, unit, type Turn } from "./spin.ts";

/** Where the joints of a person 1 m tall are, in the pose with the arms straight out. The right side is the mirror of the left. */
const JOINTS = {
  Hips: [0, 0.528, 0], Spine: [0, 0.583, 0], Chest: [0, 0.694, 0], Neck: [0, 0.822, 0], Head: [0, 0.867, 0], HeadTop: [0, 1, 0],
  LeftShoulder: [0.017, 0.8, 0], LeftUpperArm: [0.1, 0.8, 0], LeftLowerArm: [0.256, 0.8, 0], LeftHand: [0.4, 0.8, 0], LeftHandTip: [0.489, 0.8, 0],
  LeftUpperLeg: [0.056, 0.511, 0], LeftLowerLeg: [0.056, 0.278, 0], LeftFoot: [0.056, 0.044, -0.011], LeftToes: [0.056, 0.011, 0.056], LeftToesTip: [0.056, 0.011, 0.094],
} as const satisfies Record<string, Point>;
type Joint = keyof typeof JOINTS;

type Side<T extends string> = T extends `Left${infer U}` ? `Left${U}` | `Right${U}` : T;
/** The bones of a person, by the names that Unity, Godot and VRM know. */
export type Body = { [name in Side<Exclude<Joint, "HeadTop" | "LeftHandTip" | "LeftToesTip">> | "Root"]: Bone & { from: Point; to: Point } };

/** For each bone the one it hangs on, where it ends, and how it rests: as those engines keep a bone, its Y along it. */
const UP = STILL;
const OUT: Turn = [-0.5, -0.5, -0.5, 0.5];
const DOWN: Turn = [1, 0, 0, 0];
const AHEAD: Turn = [0, Math.SQRT1_2, Math.SQRT1_2, 0];
const BONES: [name: Joint, on: string, to: Joint, rest: Turn][] = [
  ["Hips", "Root", "Spine", UP], ["Spine", "Hips", "Chest", UP], ["Chest", "Spine", "Neck", UP], ["Neck", "Chest", "Head", UP], ["Head", "Neck", "HeadTop", UP],
  ["LeftShoulder", "Chest", "LeftUpperArm", OUT], ["LeftUpperArm", "LeftShoulder", "LeftLowerArm", OUT], ["LeftLowerArm", "LeftUpperArm", "LeftHand", OUT], ["LeftHand", "LeftLowerArm", "LeftHandTip", OUT],
  ["LeftUpperLeg", "Hips", "LeftLowerLeg", DOWN], ["LeftLowerLeg", "LeftUpperLeg", "LeftFoot", DOWN], ["LeftFoot", "LeftLowerLeg", "LeftToes", AHEAD], ["LeftToes", "LeftFoot", "LeftToesTip", AHEAD],
];

/**
 * The bones of a person of this height, for `moving`: 22 of them, named as game engines name them, so a clip made for one figure
 * plays on another. The figure is made with its arms straight out to the sides, legs straight down, on the ground around the
 * origin. `places` says where its joints really are, the left side only (+X): `person(1.1, { Neck: [0, 0.62, 0], Head: [0, 0.66, 0] })`.
 */
export function person(tall = 1.7, places: { [joint in Joint]?: Point } = {}): Body {
  if (!(tall > 0 && Number.isFinite(tall))) throw new Error(`person: a height of ${tall} m can't be. Write person(1.7).`);
  const names = Object.keys(JOINTS);
  for (const [name, p] of Object.entries(places)) {
    if (name.startsWith("Right")) throw new Error(`person: give the left side only, as ${name.replace("Right", "Left")}. The right side is its mirror.`);
    if (!names.includes(name)) throw new Error(`person: there is no joint "${name}". The joints are ${names.join(", ")}.`);
    if (!Array.isArray(p) || p.length !== 3 || !p.every(Number.isFinite)) throw new Error(`person: ${name} is ${JSON.stringify(p)}. It must be a place, [x, y, z].`);
    if (name.startsWith("Left") && !(p[0]! > 0)) throw new Error(`person: ${name} is at x = ${p[0]}. A figure looks to +Z, so its left side has x above 0.`);
  }
  const at = (joint: Joint): Point => places[joint] ?? (JOINTS[joint].map((x) => x * tall) as unknown as Point);
  const other = ([x, y, z]: Point): Point => [-x, y, z];
  const out: Record<string, Bone> = { Root: { from: [0, 0, 0], to: [0, 0, tall * 0.1], bends: false, rest: AHEAD } };
  for (const [name, on, to, rest] of BONES) out[name] = { from: at(name), to: at(to), on, rest };
  for (const [name, on, to, rest] of BONES)
    if (name.startsWith("Left"))
      // Mirrored, an arm rests the other way about.
      out[name.replace("Left", "Right")] = { from: other(at(name)), to: other(at(to)), on: on.replace("Left", "Right"), rest: rest === OUT ? [-0.5, 0.5, 0.5, 0.5] : rest };
  return out as unknown as Body;
}

/**
 * The poses that bring a foot or a hand to a place, bending the knee or the elbow: `reach(bones, "LeftFoot", [0.1, 0.08, 0.3])` gives
 * them for the three bones that end there. `poses` are those of the bones above, such as the hips, at that moment. `turn` is how the foot
 * itself is turned, in degrees: left out, it stays as it was made. `bend` is the way the knee or elbow points: forward for a leg and
 * back for an arm if left out.
 */
export function reach(bones: { [name: string]: Bone }, tip: string, place: Point, { poses = {}, turn = [0, 0, 0], bend }: { poses?: { [bone: string]: Pose }; turn?: Point; bend?: Point } = {}): { [bone: string]: Pose } {
  const say = (name: string | undefined, what: string): [string, Bone & { from: Point }] => {
    const bone = name === undefined ? undefined : bones[name];
    if (!bone) throw new Error(`reach: ${what}. Name the last of three bones that hang on each other, such as "LeftFoot".`);
    const from = bone.from ?? (bone.on === undefined ? undefined : bones[bone.on]?.to);
    if (!from) throw new Error(`reach: the bone ${name} needs a from: [x, y, z].`);
    return [name!, { ...bone, from }];
  };
  const [, end] = say(tip, `there is no bone "${tip}"`);
  const [lowName, low] = say(end.on, `${tip} hangs on nothing`);
  const [topName, top] = say(low.on, `${tip} hangs on ${lowName}, which hangs on nothing`);
  // Where what carries the limb is at that moment.
  let [stands, looks]: [Point, Turn] = [[0, 0, 0], STILL];
  let above: Point = [0, 0, 0];
  const chain: string[] = [];
  for (let b = top.on; b !== undefined; b = bones[b]?.on) chain.unshift(b);
  for (const name of chain) {
    const { from } = say(name, `there is no bone "${name}"`)[1];
    const { move = [0, 0, 0], turn: how, scale } = poses[name] ?? {};
    if (scale !== undefined && scale !== 1) throw new Error(`reach: ${name} is scaled at that moment, which a limb on it can't make up for. Scale the bone Root instead, or nothing.`);
    stands = plus(stands, spun(looks, plus(plus(from, above, -1), move)));
    looks = after(looks, composed(how));
    above = from;
  }
  const start = plus(stands, spun(looks, plus(top.from, above, -1)));
  const [a, b] = [plus(low.from, top.from, -1), plus(end.from, low.from, -1)];
  const [la, lb] = [length(a), length(b)];
  const way = plus(place, start, -1);
  const far = length(way);
  const [least, most] = [Math.abs(la - lb), la + lb];
  const cm = (x: number) => `${+(x * 100).toFixed(1)} cm`;
  if (far > most * 1.0005) throw new Error(`reach: ${tip} can't get to [${place.map((x) => +x.toFixed(3)).join(", ")}]. It is ${cm(far)} from ${topName}, and the limb is ${cm(most)} long. Bring the place nearer, or move what carries the limb, as in poses: { Hips: { move: [0, ${-(far - most * 0.98).toFixed(3)}, 0] } }.`);
  if (far < least * 0.9995 || far < 1e-9) throw new Error(`reach: ${tip} can't get to [${place.map((x) => +x.toFixed(3)).join(", ")}], ${cm(far)} from ${topName}: folded up, the limb is still ${cm(least)} long.`);
  const long = Math.min(Math.max(far, least), most);
  const to = unit(way);
  const rest = unit(plus(end.from, top.from, -1));
  const leg = rest[1] < -0.7;
  const pole = bend ?? (leg ? [0, 0, 1] : [0, 0, -1]);
  // The hinge it bends around, as made and now.
  const made = unit(cross(rest, leg ? [0, 0, 1] : [0, 0, -1]));
  const flat = plus(made, to, -dot(made, to));
  const swung = cross(to, unit(pole));
  const hinge = unit(length(swung) > 0.2 && (!leg || bend) ? swung : length(flat) > 0.05 ? flat : swung);
  const along = (la * la - lb * lb + long * long) / (2 * long);
  const aside = Math.sqrt(Math.max(0, la * la - along * along));
  const knee = plus(plus([0, 0, 0], to, along), unit(cross(hinge, to)), aside);
  const brought = (from: Point, now: Point): Turn => {
    const square = (v: Point, h: Point): Turn => {
      const x = unit(v);
      const y = unit(plus(h, x, -dot(h, x)));
      return frame(x, y, cross(x, y));
    };
    return after(square(now, hinge), undo(square(from, made)));
  };
  const upper = brought(a, knee);
  const lower = brought(b, plus(plus([0, 0, 0], to, long), knee, -1));
  const pose = (t: Turn): Pose => ({ turn: [t] });
  return { [topName]: pose(after(undo(looks), upper)), [lowName]: pose(after(undo(upper), lower)), [tip]: pose(after(undo(lower), turned(turn))) };
}

/** Turns one after the other, as a pose may have them, as one. */
export function composed(turn: Pose["turn"]): Turn {
  if (!turn) return STILL;
  const all = typeof turn[0] === "number" ? [turn as Point] : (turn as readonly (Point | Turn)[]);
  return all.reduce<Turn>((sum, t) => after(t.length === 4 ? t : turned(t), sum), STILL);
}
