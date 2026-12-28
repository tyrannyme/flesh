import assert from "node:assert/strict";
import { test } from "node:test";
import { ball, box, handOf, human, moving, person, tube, type Point } from "../src/ts/index.ts";

const size = (n: number) => +n.toFixed(3);

test("a grown person stands as person() does, as tall as asked, with a hand on each side", () => {
  const him = human({ tall: 1.8, sex: "man" });
  assert.equal(size(him.skin.bounds.low[1]), 0);
  assert.equal(size(him.skin.bounds.high[1]), 1.8);
  assert.deepEqual(Object.keys(him.bones), Object.keys(person(1.8)));
  const { LeftUpperArm, LeftLowerArm, LeftHand, LeftUpperLeg, LeftFoot } = him.bones;
  assert.equal(size(LeftUpperArm.from[1]), size(LeftLowerArm.from[1]));
  assert.equal(size(LeftHand.from[2]), size(LeftUpperArm.from[2]));
  assert.ok(Math.abs(LeftUpperLeg.from[0] - LeftFoot.from[0]) < 0.002);
  assert.deepEqual(handOf(him.skin).map((h) => h.side).sort(), ["left", "right"]);
  for (const h of handOf(him.skin)) assert.ok(h.palm[1] < -0.999);
});

test("a face, a build and an age change the form, and the same words give the same numbers", () => {
  const plain = human({ sex: 0 }), nose = human({ sex: 0, face: { noseWidth: 1 } });
  const wide = (h: typeof plain) => h.lines.noseWing.left.at(-1)![0] - h.lines.noseWing.right.at(-1)![0];
  assert.ok(wide(nose) > wide(plain) * 1.05);
  assert.ok(human({ weight: 1 }).bones.Hips.from[1] > 0.5);
  assert.deepEqual(human({ age: 70, from: { asia: 1 } }).skin.mesh.co, human({ age: 70, from: { asia: 1 } }).skin.mesh.co);
  assert.throws(() => human({ face: { nose: 1 } as object }), /face has no "nose"/);
  assert.throws(() => human({ face: { earsPointed: -1 } }), /from 0 to 1/);
  assert.throws(() => human({ age: 12 }), /from 18 to 90/);
});

test("a hand closes around what it holds, and a smile is a morph", () => {
  const him = human({ hands: { right: { hold: 0.02 } }, morphs: ["smile"] });
  const right = handOf(him.skin).find((h) => h.side === "right")!;
  assert.equal(size(right.hold!.radius), 0.02);
  const off = him.skin.points.filter((p) => p[0] < him.bones.RightHand.from[0] - 0.02 && Math.abs(p[2] - right.hold!.at[2]) < 0.03).map((p) => Math.hypot(p[0] - right.hold!.at[0], p[1] - right.hold!.at[1]));
  // Flesh gives way by a few millimetres, and the hand closes around.
  assert.ok(Math.min(...off) > 0.015, `a finger is ${size(0.02 - Math.min(...off))} m deep in the staff`);
  assert.ok(off.filter((d) => d < 0.026).length > 60);
  assert.deepEqual(Object.keys(moving({ face: him.bare("Head") }, { bones: him.bones, clips: { glad: { face: { 0: {}, 1: { smile: 1 } } } } })).length > 0, true);
});

test("cloth lies around the body, ends in a clean hem where it is told to, and bends with it", () => {
  const him = human({});
  const shirt = him.wear(([x, y]) => y > 1 && Math.abs(x) < 0.4, { loose: 0.01, thick: 0.004, even: 0 });
  const { low, high } = shirt.bounds;
  assert.ok(Math.abs(low[1] - 1) < 0.012 && Math.abs(high[0] - 0.4) < 0.012, `${low} ${high}`);
  assert.throws(() => him.wear(() => false), /covers nothing/);
  const inside = him.skin.points.filter(([x, y, z]) => y > 1.1 && y < 1.2 && Math.abs(x) < 0.3 && z > 0);
  const front = Math.max(...shirt.points.filter(([, y]) => y > 1.1 && y < 1.2).map((p) => p[2]));
  assert.ok(front > Math.max(...inside.map((p) => p[2])));
});

test("straight trousers fall from the calf over the heel, and leave the foot alone", () => {
  const him = human({});
  const legs = him.wear(([x, y]) => y < 1 && Math.abs(x) < 0.3, { cut: "straight", loose: 0.01, even: 6 });
  const [ankle, knee] = [him.bones.LeftFoot.from, him.bones.LeftLowerLeg.from];
  const at = (low: number, high: number) => legs.points.filter(([x, y]) => x > 0 && y > low && y < high);
  const deep = (points: readonly Point[]) => Math.max(...points.map((p) => p[2])) - Math.min(...points.map((p) => p[2]));
  const calf = deep(at(ankle[1] + (knee[1] - ankle[1]) * 0.6, ankle[1] + (knee[1] - ankle[1]) * 0.8));
  assert.ok(Math.abs(deep(at(0, ankle[1] * 1.3)) - calf) < 0.03, `${deep(at(0, ankle[1] * 1.3))} at the hem, ${calf} at the calf`);
  const low = Math.min(...legs.points.map((p) => p[1]));
  assert.ok(low > 0 && low < ankle[1] * 0.5, `the hem is ${low} m high`);
  // Each bone that pulls has a layer, and the feet have none.
  assert.ok(legs.mesh.layers.length < him.wear(([x, y]) => y < 1 && Math.abs(x) < 0.3).mesh.layers.length);
  assert.throws(() => him.wear(() => true, { cut: "bell" } as never), /"body", "straight" or "skirt"/);
});

test("a face has every expression and sound a game asks for, and ones of its own", () => {
  const her = human({ morphs: "all", expressions: { welcome: { smile: 0.9, "browsUp.left": 1 } } });
  const model = moving({ head: her.bare("Head"), eyes: her.eyes(), teeth: her.teeth }, { bones: her.bones, clips: {
    talk: { mood: { 0: {}, 1: { welcome: 1, aa: 0.5 } }, look: "ahead" }, half: { mood: { 0: { blink: 0.5 }, 1: { blink: 0.5 } } } } });
  const head = model.parts.find((p) => p.name === "head")!;
  for (const word of ["blink", "happy", "angry", "sad", "relaxed", "surprised", "laugh", "aa", "ih", "ou", "ee", "oh", "mbp", "fv", "lookUp", "lookDown", "welcome"]) assert.ok(head.morphs!.includes(word), word);
  assert.ok(!head.morphs!.includes("smile"));
  // Skin, eyes and teeth go along, each with what it has.
  assert.deepEqual(model.clips[0]!.tracks.filter((t) => t.what === "morphs").map((t) => t.part.split(".").pop()).filter((p) => p !== "eyes").sort(), ["head", "teeth"]);
  // Half shut, no lid cuts into the eye.
  const { low, high } = her.eyes().bounds;
  const r = (high[1] - low[1]) / 2;
  const middle = [high[0] - r, low[1] + r, high[2] - r] as const;
  const off = (p: readonly number[]) => Math.hypot(p[0]! - middle[0], p[1]! - middle[1], p[2]! - middle[2]) / r;
  const [open, half] = [model.still, model.at("half", 0.5)].map((all) => all.find((p) => p.name === "head")!.shape!.points) as unknown as [readonly (readonly number[])[], readonly (readonly number[])[]];
  // What lies in front of the eye when it is open, and not the pocket behind the lid.
  const lids = open.flatMap((p, v) => (off(p) > 0.99 && off(p) < 1.3 && p[2]! > middle[2] && off(half[v]!) !== off(p) ? [off(half[v]!)] : []));
  assert.ok(lids.length > 20, `${lids.length}`);
  assert.ok(Math.min(...lids) > 0.97, `${Math.min(...lids)}`);
  assert.throws(() => moving({ head: her.bare("Head") }, { bones: her.bones, clips: { a: { mood: { 0: { hapy: 1 } } } } }), /mood in the clip a has "hapy"/);
});

test("fingers have bones when asked, and a place inside the mouth is told from the lips", () => {
  const her = human({ fingers: true });
  assert.equal(Object.keys(her.bones).length, Object.keys(human({}).bones).length + 30);
  assert.equal(her.bones.LeftIndex2!.on, "LeftIndex1");
  const fist = moving({ hand: her.bare("LeftHand") }, { bones: her.bones, clips: { close: { LeftIndex1: { 0: {}, 1: { turn: [0, 0, -70] } } } } });
  const low = (at: number) => Math.min(...fist.at("close", at)[0]!.shape!.points.map((p) => p[1]));
  assert.ok(low(1) < low(0) - 0.02);
  const [mouth, front] = [her.lines.mouth[8]!, her.lines.upperLip[10]!];
  assert.ok(her.inMouth([mouth[0], mouth[1], mouth[2] - 0.02]));
  assert.ok(!her.inMouth(front));
  // The nape is as high as the mouth.
  assert.ok(her.skin.points.some((p) => her.inMouth(p)) && her.skin.points.every((p) => p[2] > mouth[2] - 0.12 || !her.inMouth(p)));
});

test("what follows a shape goes along with it", () => {
  const face = ball(0.1, 24).at(0, 1, 0).morph("up", ([x, y, z]) => [x, y + (z > 0 ? 0.03 : 0), z]).follow("Head");
  const brow = box(0.04, 0.004, 0.004).at(0, 1.02, 0.1).follow(face);
  const horn = tube([[0, 1.02, 0.09], [0, 1.02, -0.3]], 0.004).follow(face, () => [0, 1.02, 0.1]);
  const model = moving({ face, brow, horn }, { bones: { Head: { from: [0, 0.9, 0], to: [0, 1.1, 0] } }, clips: { a: { mood: { 0: {}, 1: { up: 1 } } } } });
  const at = (part: string, t: number) => model.at("a", t).flatMap(function all(p): typeof model.still { return [p, ...p.parts.flatMap(all)]; }).find((p) => p.name === part)!.shape!.middle[1];
  for (const part of ["brow", "horn"]) assert.ok(Math.abs(at(part, 1) - at(part, 0) - 0.03) < 0.001, part);
  assert.throws(() => brow.follow(ball(1)), /no bones and no morphs/);
});

test("cloth needs a finite number of passes, a real hem and room on the body", () => {
  const who = human();
  const legs = ([, y]: Point) => y < 1;
  assert.throws(() => who.wear(legs, { cut: "straight", even: NaN }), /wear.*even.*whole number/);
  assert.throws(() => who.wear(legs, { thick: 0 }), /wear.*thick.*above 0/);
  assert.throws(() => who.wear(legs, { loose: () => NaN }), /wear.*loose.*metres/);
  assert.throws(() => who.wear(([x, y]) => x > 0 && y < -0.5), /wear.*covers nothing/);
});

test("an expression names a movement and the half of the face that makes it", () => {
  const face = (part: string) => human({ expressions: { wave: { [part]: 1 } }, morphs: ["wave"] }).skin;
  assert.throws(() => face("smile.levt"), /wave.*smile.levt.*left.*right/);
  assert.throws(() => face("smill.left"), /wave.*smill.*smile/);
});
