import type { Bone, Pose } from "./motion.ts";
import { join, Shape, type Point } from "./shape.ts";
import { call, op } from "./kernel.ts";
import { after, cross, dot, frame, length, plus, spun, STILL, turned, undo, unit, type Turn } from "./spin.ts";

/** Where the joints of a person 1 m tall are, in the pose with the arms straight out. The right side is the mirror of the left. */
const JOINTS = {
  Hips: [0, 0.528, 0], Spine: [0, 0.583, 0], Chest: [0, 0.694, 0], Neck: [0, 0.822, 0], Head: [0, 0.867, 0], HeadTop: [0, 1, 0],
  LeftShoulder: [0.017, 0.8, 0], LeftUpperArm: [0.1, 0.8, 0], LeftLowerArm: [0.256, 0.8, 0], LeftHand: [0.4, 0.8, 0], LeftHandTip: [0.489, 0.8, 0],
  LeftUpperLeg: [0.056, 0.511, 0], LeftLowerLeg: [0.056, 0.278, 0], LeftFoot: [0.056, 0.044, -0.011], LeftToes: [0.056, 0.011, 0.056], LeftToesTip: [0.056, 0.011, 0.094],
} as const satisfies Record<string, Point>;
type Joint = keyof typeof JOINTS;

/** The same for a cartoon of three heads: a head of a third, a hand half as long, the waist at 45 in 100, shoulders that hold the arms
 * clear of a round body. Between the two and past them goes in step with the size of the head. */
const CARTOON: Record<Joint, Point> = {
  Hips: [0, 0.4, 0], Spine: [0, 0.45, 0], Chest: [0, 0.53, 0], Neck: [0, 0.64, 0], Head: [0, 1 - 1 / 3, 0], HeadTop: [0, 1, 0],
  LeftShoulder: [0.03, 0.605, 0], LeftUpperArm: [0.145, 0.6, 0], LeftLowerArm: [0.27, 0.6, 0], LeftHand: [0.395, 0.6, 0], LeftHandTip: [0.395 + 1 / 6, 0.6, 0],
  LeftUpperLeg: [0.075, 0.38, 0], LeftLowerLeg: [0.075, 0.21, 0], LeftFoot: [0.075, 0.05, -0.011], LeftToes: [0.075, 0.015, 0.075], LeftToesTip: [0.075, 0.015, 0.12],
};
/** The head of the first, as a share of the height. */
const HEAD = 1 - JOINTS.Head[1];

type Side<T extends string> = T extends `Left${infer U}` ? `Left${U}` | `Right${U}` : T;
/** The bones of a person, by the names that Unity, Godot and VRM know. */
export type Body = { [name in Side<Exclude<Joint, "HeadTop" | "LeftHandTip" | "LeftToesTip">> | "Root"]: Bone & { from: Point; to: Point } };

/** For each bone the one it hangs on, where it ends, and how it rests: as those engines keep a bone, its Y along it. */
const UP = STILL;
const OUT: Turn = [-0.5, -0.5, -0.5, 0.5];
const DOWN: Turn = [1, 0, 0, 0];
const AHEAD: Turn = [0, Math.SQRT1_2, Math.SQRT1_2, 0];
/** Palms face down, so thumbs are in front. */
const PALM: Point = [0, -1, 0];
const BONES: [name: Joint, on: string, to: Joint, rest: Turn][] = [
  ["Hips", "Root", "Spine", UP], ["Spine", "Hips", "Chest", UP], ["Chest", "Spine", "Neck", UP], ["Neck", "Chest", "Head", UP], ["Head", "Neck", "HeadTop", UP],
  ["LeftShoulder", "Chest", "LeftUpperArm", OUT], ["LeftUpperArm", "LeftShoulder", "LeftLowerArm", OUT], ["LeftLowerArm", "LeftUpperArm", "LeftHand", OUT], ["LeftHand", "LeftLowerArm", "LeftHandTip", OUT],
  ["LeftUpperLeg", "Hips", "LeftLowerLeg", DOWN], ["LeftLowerLeg", "LeftUpperLeg", "LeftFoot", DOWN], ["LeftFoot", "LeftLowerLeg", "LeftToes", AHEAD], ["LeftToes", "LeftFoot", "LeftToesTip", AHEAD],
];

/** Their names, the right side too. */
export const NAMES = new Set(["Root", ...BONES.flatMap(([name]) => [name, name.replace("Left", "Right")])]);

/**
 * The bones of a person of this height, for `moving`: 22 of them, named as game engines name them, so a clip made for one figure
 * plays on another. The figure is made with its arms straight out to the sides, legs straight down, on the ground around the
 * origin. `places` says where its joints really are, the left side only (+X): `person(1.1, { Neck: [0, 0.62, 0], Head: [0, 0.66, 0] })`.
 * Or give a standing figure from model(bytes) to find its joints. The arms can hang down or reach out.
 * `heads` is how many heads tall it is: 7.5 if left out, and about 3 for a cartoon. Places of your own go before it.
 */
export function person(figure: number | Shape | Record<string, Shape> = 1.7, { heads, ...places }: { [joint in Joint]?: Point } & { heads?: number } = {}): Body {
  const parts = figure instanceof Shape ? [figure] : typeof figure === "number" ? undefined : Object.values(figure ?? {});
  if (parts && (!parts.length || !parts.every((s) => s instanceof Shape && s.mesh.corners.length)))
    throw new Error("person: give the standing figure from model(bytes), a shape or a height in metres.");
  const shape = parts && join(...parts);
  const tall = typeof figure === "number" ? figure : shape!.size[1];
  if (!(tall > 0 && Number.isFinite(tall))) throw new Error(`person: a height of ${tall} m can't be. Write person(1.7).`);
  if (heads !== undefined && !(heads >= 2 && heads <= 8)) throw new Error(`person: ${JSON.stringify(heads)} heads can't be. A cartoon is about 3 heads tall, and a grown person 7.5. Write from 2 to 8.`);
  const names = Object.keys(JOINTS);
  const fit = shape && call(op.fitPerson, [heads ?? 0], [], [{ ...shape.mesh, layers: [] }]).f;
  if (fit && !fit.length)
    throw new Error(`person: can't find the legs and outstretched or hanging arms of ${figure instanceof Shape ? "this shape" : Object.keys(figure).join(", ")}. Give one standing figure facing +Z, or set the joints yourself with person(${+tall.toFixed(3)}, { LeftUpperArm: [x, y, z], … }).`);
  const point = (k: number): Point => [fit![3 * k]!, fit![3 * k + 1]!, fit![3 * k + 2]!];
  const root: Point = fit ? point(names.length) : [0, 0, 0];
  if (fit && Math.abs(root[0]) >= point(names.indexOf("LeftUpperLeg"))[0] - root[0])
    throw new Error(`person: the middle of the figure is at x = ${+root[0].toFixed(3)}. Centre it on x = 0 before fitting, as in figure.at(${-root[0]}, 0, 0).`);
  for (const [name, p] of Object.entries(places)) {
    if (name.startsWith("Right")) throw new Error(`person: give the left side only, as ${name.replace("Right", "Left")}. The right side is its mirror.`);
    if (!names.includes(name)) throw new Error(`person: there is no joint "${name}". The joints are ${names.join(", ")}.`);
    if (!Array.isArray(p) || p.length !== 3 || !p.every(Number.isFinite)) throw new Error(`person: ${name} is ${JSON.stringify(p)}. It must be a place, [x, y, z].`);
    if (name.startsWith("Left") && !(p[0]! > root[0])) throw new Error(`person: ${name} is at x = ${p[0]}. A figure looks to +Z, so its left side has x above ${root[0]}.`);
  }
  const drawn = heads === undefined ? 0 : (1 / heads - HEAD) / (1 / 3 - HEAD);
  const at = (joint: Joint): Point => places[joint] ?? (fit ? point(names.indexOf(joint)) : JOINTS[joint].map((x, a) => (x + (CARTOON[joint][a]! - x) * drawn) * tall) as unknown as Point);
  const other = ([x, y, z]: Point): Point => [fit ? 2 * root[0] - x : -x, y, z];
  const palm = (side: number): Point => {
    if (!fit) return PALM;
    const [x, y] = plus(at("LeftHandTip"), at("LeftHand"), -1);
    return unit([side * y, -x, 0]);
  };
  const out: Record<string, Bone> = { Root: { from: root, to: plus(root, [0, 0, tall * 0.1]), bends: false, rest: AHEAD } };
  for (const [name, on, to, rest] of BONES) out[name] = { from: at(name), to: at(to), on, rest, ...(name === "LeftHand" && { palm: palm(1) }) };
  for (const [name, on, to, rest] of BONES)
    if (name.startsWith("Left"))
      // Mirrored, an arm rests the other way about.
      out[name.replace("Left", "Right")] = { from: other(at(name)), to: other(at(to)), on: on.replace("Left", "Right"), rest: rest === OUT ? [-0.5, 0.5, 0.5, 0.5] : rest, ...(name === "LeftHand" && { palm: palm(-1) }) };
  return out as unknown as Body;
}

/**
 * The poses that bring a foot or a hand to a place, bending the knee or the elbow: `reach(bones, "LeftFoot", [0.1, 0.08, 0.3])` gives
 * them for the three bones that end there. `poses` are those of the bones above, such as the hips, at that moment. A foot stays turned as
 * it was made, and a hand goes on in line with its forearm. `palm` is the way the palm faces instead, and `fingers` the way they point:
 * `reach(bones, "RightHand", cup, { palm: [1, 0, 0] })`. `turn` turns foot or hand by degrees from how it was made. `bend` is the way
 * the knee or elbow points. Left out, a limb that was made bent goes on bending that way, a straight leg bends forward, and a straight arm
 * down, back and out. A bent limb whose end is where it was made doesn't turn at all.
 */
export function reach(bones: { [name: string]: Bone }, tip: string, place: Point, { poses = {}, turn, palm, fingers, bend }: { poses?: { [bone: string]: Pose }; turn?: Point; palm?: Point; fingers?: Point; bend?: Point } = {}): { [bone: string]: Pose } {
  const say = (name: string | undefined, what: string): [string, Bone & { from: Point }] => {
    const bone = name === undefined ? undefined : bones[name];
    if (!bone) throw new Error(`reach: ${what}. Name the last of three bones that hang on each other, such as "LeftFoot".`);
    const from = bone.from ?? (bone.on === undefined ? undefined : bones[bone.on]?.to);
    if (!from) throw new Error(`reach: the bone ${name} needs a from: [x, y, z].`);
    return [name!, { ...bone, from }];
  };
  for (const [what, p] of Object.entries({ place, bend, palm, fingers, turn })) {
    if (p === undefined) continue;
    if (!Array.isArray(p) || p.length !== 3 || !p.every(Number.isFinite)) throw new Error(`reach: ${what} for ${tip} is ${JSON.stringify(p)}. Write [x, y, z].`);
    if (what !== "place" && what !== "turn" && !length(p)) throw new Error(`reach: ${what} for ${tip} needs a direction. Give it a nonzero [x, y, z] or leave it out.`);
  }
  const [, end] = say(tip, `there is no bone "${tip}"`);
  const [lowName, low] = say(end.on, `${tip} hangs on nothing`);
  const [topName, top] = say(low.on, `${tip} hangs on ${lowName}, which hangs on nothing`);
  const { stands, looks, above } = carrying("reach", bones, top.on, poses);
  const start = plus(stands, spun(looks, plus(top.from, above, -1)));
  const [a, b] = [plus(low.from, top.from, -1), plus(end.from, low.from, -1)];
  const [la, lb] = [length(a), length(b)];
  if (!(la && lb && length(plus(end.from, top.from, -1)))) throw new Error(`reach: ${topName}, ${lowName} and ${tip} need three different joints. Move their starting points apart.`);
  const way = plus(place, start, -1);
  const far = length(way);
  const [least, most] = [Math.abs(la - lb), la + lb];
  const cm = (x: number) => `${+(x * 100).toFixed(1)} cm`;
  if (far > most * 1.0005) throw new Error(`reach: ${tip} can't get to [${place.map((x) => +x.toFixed(3)).join(", ")}]. It is ${cm(far)} from ${topName}, and the limb is ${cm(most)} long. Bring the place nearer, or move what carries the limb, as in poses: { Hips: { move: [0, ${-(far - most * 0.98).toFixed(3)}, 0] } }.`);
  if (far < least * 0.9995 || far < 1e-9) throw new Error(`reach: ${tip} can't get to [${place.map((x) => +x.toFixed(3)).join(", ")}], ${cm(far)} from ${topName}: folded up, the limb is still ${cm(least)} long.`);
  const long = Math.min(Math.max(far, least), most);
  const to = unit(way);
  const rest = unit(plus(end.from, top.from, -1));
  // An arm may hang down as it was made, too. Its end is a hand by name, or has a palm.
  const leg = rest[1] < -0.7 && !end.palm && !/hand|palm|wrist/i.test(tip);
  // What is bent as it was made says itself around which hinge, from 6 degrees on.
  const fold = cross(unit(b), unit(a));
  const bent = length(fold) > 0.1;
  // A relaxed elbow is lower than the hand, a little behind and a little out.
  const pole = bend ?? (leg ? [0, 0, 1] : [top.from[0] < 0 ? -0.4 : 0.4, -0.7, -0.6]);
  // The hinge it bends around, as made and now.
  // A straight limb along Z has no hinge against Z. Bend it down in that case.
  const normal = cross(rest, leg ? [0, 0, 1] : [0, 0, -1]);
  const made = bent ? unit(fold) : unit(length(normal) > 1e-9 ? normal : cross(rest, [0, -1, 0]));
  const kept = bent ? spun(looks, made) : made;
  const flat = plus(kept, to, -dot(kept, to));
  const swung = cross(to, unit(pole));
  const axis = length(swung) > 0.2 && (bend || !(leg || bent)) ? swung : length(flat) > 0.05 ? flat : swung;
  if (!(length(axis) > 1e-9)) throw new Error(`reach: ${tip} points along its hinge. Give bend a direction across the limb, such as [0, -1, 0].`);
  const hinge = unit(axis);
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
  const held = (): Turn => {
    if (turn) return turned(turn);
    if (!palm && !fingers) return leg ? STILL : lower;
    if (!end.palm || !end.to) throw new Error(`reach: which way does the palm of ${tip} face as it was made? Say so on its bone, as in ${tip}: { …, to: [x, y, z], palm: [0, -1, 0] }, or use the bones of person().`);
    const along = unit(plus(end.to, end.from, -1));
    const square = (way: Point, face: Point): Turn => {
      const x = unit(way);
      const side = plus(face, x, -dot(face, x));
      if (length(side) < 0.1 * length(face)) throw new Error(`reach: the palm of ${tip} can't face along its own fingers, which point to [${x.map((v) => +v.toFixed(2)).join(", ")}]. Turn palm, or say fingers: [x, y, z].`);
      const y = unit(side);
      return frame(x, y, cross(x, y));
    };
    return after(square(fingers ?? spun(lower, along), palm ?? spun(lower, end.palm)), undo(square(along, end.palm)));
  };
  const hand = held();
  const forearm = leg ? lower : after(shared(after(hand, undo(lower)), unit(plus(plus([0, 0, 0], to, long), knee, -1))), lower);
  return { [topName]: pose(after(undo(looks), upper)), [lowName]: pose(after(undo(upper), forearm)), [tip]: pose(after(undo(forearm), hand)) };
}

/**
 * The pose of a bone that is carried and keeps its own way up: a lantern or a bucket in a hand hangs straight down whatever the arm does.
 * `carry(bones, "Lantern", { poses })`, where `poses` are those of all that carries it. It goes around with what carries it, and only
 * doesn't tip. `swing` tips it by degrees around x, y and z of the world. `turn` says instead how it stands in the world, by degrees from how
 * it was made, and `at` where its joint is, for what is taken elsewhere: a helmet that is worn and then held against the hip.
 */
export function carry(bones: { [name: string]: Bone }, name: string, { poses = {}, at, turn, swing }: { poses?: { [bone: string]: Pose }; at?: Point; turn?: Point; swing?: Point } = {}): { [bone: string]: Pose } {
  const bone = bones[name];
  if (!bone) throw new Error(`carry: there is no bone "${name}". Give what is carried a bone of its own on what carries it: Lantern: { on: "RightHand", from: grip, to: below }.`);
  const from = bone.from ?? (bone.on === undefined ? undefined : bones[bone.on]?.to);
  if (!from) throw new Error(`carry: the bone ${name} needs a from: [x, y, z], where it hangs.`);
  for (const [what, p] of Object.entries({ at, turn, swing })) if (p && !(p.length === 3 && p.every(Number.isFinite))) throw new Error(`carry: ${what} is ${JSON.stringify(p)}. Write [x, y, z].`);
  const { stands, looks, above } = carrying("carry", bones, bone.on, poses);
  const start = plus(stands, spun(looks, plus(from, above, -1)));
  const own = turn ? turned(turn) : after(level(spun(looks, [0, 1, 0]), spun(looks, [1, 0, 0])), looks);
  return { [name]: { ...(at && { move: spun(undo(looks), plus(at, start, -1)) }), turn: [after(undo(looks), swing ? after(turned(swing), own) : own)] } };
}

/** The least turn that brings what points `up` upright again. One that is upside down turns around `side`. */
function level(up: Point, side: Point): Turn {
  const axis = cross(up, [0, 1, 0]);
  // Close to half a turn, 1 + up.y loses the small angle that remains.
  if (up[1] < 0 && length(axis) < 1e-12) return [side[0], side[1], side[2], 0];
  const w = up[1] < -0.999999 ? dot(axis, axis) / (1 - up[1]) : 1 + up[1];
  const size = Math.sqrt(dot(axis, axis) + w * w);
  return [axis[0] / size, axis[1] / size, axis[2] / size, w / size];
}

/** Where a bone starts and how it is turned, when it and those above it do this. `above` is where it starts as it was made. */
function carrying(who: string, bones: { [name: string]: Bone }, last: string | undefined, poses: { [bone: string]: Pose }): { stands: Point; looks: Turn; above: Point } {
  let [stands, looks, above]: [Point, Turn, Point] = [[0, 0, 0], STILL, [0, 0, 0]];
  const chain: string[] = [];
  for (let b = last; b !== undefined; b = bones[b]?.on) {
    if (!bones[b]) throw new Error(`${who}: there is no bone "${b}". The bones are ${Object.keys(bones).join(", ")}.`);
    if (chain.includes(b)) throw new Error(`${who}: the bones ${chain.join(", ")} form a circle. Let one hang on nothing.`);
    chain.unshift(b);
  }
  for (const name of chain) {
    const bone = bones[name]!;
    const from = bone.from ?? (bone.on === undefined ? undefined : bones[bone.on]?.to);
    if (!from) throw new Error(`${who}: the bone ${name} needs a from: [x, y, z].`);
    const { move = [0, 0, 0], turn: how, scale } = poses[name] ?? {};
    if (scale !== undefined && scale !== 1) throw new Error(`${who}: ${name} is scaled at that moment, which what hangs on it can't make up for. Scale the bone Root instead, or nothing.`);
    stands = plus(stands, spun(looks, plus(plus(from, above, -1), move)));
    looks = after(looks, composed(how));
    above = from;
  }
  return { stands, looks, above };
}

/**
 * Where a place on the figure, as it was made, is in a pose, when it goes along with this bone: `whereIs(bones, "Head", [0, 1.3, 0], poses)` is
 * where the top of the head went. So a hand can reach for the other one, and who lies on his back can lie on the ground.
 */
export function whereIs(bones: { [name: string]: Bone }, bone: string, place: Point, poses: { [bone: string]: Pose } = {}): Point {
  if (!Array.isArray(place) || place.length !== 3 || !place.every(Number.isFinite)) throw new Error(`whereIs: ${JSON.stringify(place)} is no place. Write [x, y, z], as the figure was made.`);
  const { stands, looks, above } = carrying("whereIs", bones, bone, poses);
  return plus(stands, spun(looks, plus(place, above, -1)));
}

/** Half of what a turn turns around this axis. A forearm twists along with its hand, and so spreads the twist over its length. */
function shared(turn: Turn, axis: Point): Turn {
  const much = dot([turn[0], turn[1], turn[2]], axis);
  const w = Math.abs(turn[3]);
  const far = Math.sqrt(much * much + w * w);
  if (far < 1e-9) return STILL;
  const [s, c] = [(much * (turn[3] < 0 ? -1 : 1)) / far, w / far + 1];
  const size = Math.sqrt(s * s + c * c);
  return [(axis[0] * s) / size, (axis[1] * s) / size, (axis[2] * s) / size, c / size];
}

/** Turns one after the other, as a pose may have them, as one. */
export function composed(turn: Pose["turn"]): Turn {
  if (!turn) return STILL;
  const all = typeof turn[0] === "number" ? [turn as Point] : (turn as readonly (Point | Turn)[]);
  return all.reduce<Turn>((sum, t) => after(t.length === 4 ? t : turned(t), sum), STILL);
}
