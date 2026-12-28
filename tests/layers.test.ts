// Clips that play at the same time, and the speed of a walk in place. Run with `node --test tests/layers.test.ts`.

import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { strays } from "../src/ts/check.ts";
import { glb } from "../src/ts/glb.ts";
import { load } from "../src/ts/kernel.ts";
import { moving, type Bone, type Moves, type Pose } from "../src/ts/motion.ts";
import { carry, person, reach, whereIs } from "../src/ts/person.ts";
import { open } from "../src/ts/read.ts";
import { box, join, tube, type Point } from "../src/ts/shape.ts";

if (process.env["FLESH_WASM"]) load(new Uint8Array(fs.readFileSync(process.env["FLESH_WASM"])));

const bones = person(1, { heads: 3 });
const layers = { legs: "Root", arms: "Spine" };
const parts = () => {
  const [hip, knee, foot] = [bones.LeftUpperLeg.from, bones.LeftLowerLeg.from, bones.LeftFoot.from];
  const leg = tube([hip, knee, [foot[0], foot[1], 0]], 0.04, 8).follow(["LeftUpperLeg", "LeftLowerLeg"]);
  const shoe = box(0.06, 0.04, 0.14).at(foot[0], 0.02, 0.02).follow("LeftFoot");
  return {
    trunk: tube([[0, 0.38, 0], [0, 0.5, 0], [0, 0.64, 0]], 0.1, 12).follow(["Hips", "Spine", "Chest"]),
    head: box(0.2, 0.3, 0.2).at(0, 0.67, 0).follow("Head"),
    legs: join(leg, leg.flip().follow(["RightUpperLeg", "RightLowerLeg"])),
    shoes: join(shoe, shoe.flip().follow("RightFoot")),
  };
};
/** A walk whose feet go back by `far` metres in the half of `seconds` that they stand. */
const walk = (seconds: number, far: number, speed?: number): Moves => ({
  loop: true, seconds, ...(speed !== undefined && { speed }), pose: (t) => {
    const Hips = { move: [0, -0.03, 0] as Point };
    const step = (side: "Left" | "Right", t: number) => {
      const [x, y] = bones[`${side}Foot`].from;
      const z = t < 0.5 ? far * (0.5 - 2 * t) : -far * Math.cos((2 * t - 1) * Math.PI) * 0.5;
      return reach(bones, `${side}Foot`, [x, y + (t < 0.5 ? 0 : 0.05 * Math.sin((2 * t - 1) * Math.PI)), z], { poses: { Hips } });
    };
    return { Hips, ...step("Left", t), ...step("Right", (t + 0.5) % 1) };
  },
});
const nod: Moves = { seconds: 0.5, Head: { 0: {}, 0.25: { turn: [20, 0, 0] }, 0.5: {} } };

test("the file says a clip's layer and speed, and reads back the same", () => {
  const m = moving(parts(), { bones, layers, clips: { walk: { layer: "legs", ...walk(0.8, 0.16, 0.4) }, nod: { layer: "arms", extras: { bows: 0.25, by: [20, 0] }, ...nod }, both: { ...nod } } });
  const { clips } = open(glb("model", m.parts, m).bytes);
  assert.deepEqual(clips.map(({ name, loop, speed, layer }) => ({ name, loop, speed, layer })), [
    { name: "walk", loop: true, speed: 0.4, layer: "legs" }, { name: "nod", loop: false, speed: undefined, layer: "arms" }, { name: "both", loop: false, speed: undefined, layer: undefined }]);
  assert.deepEqual(clips.map((c) => c.extras), [undefined, { bows: 0.25, by: [20, 0] }, undefined]);
});

test("a clip may not move a bone of another layer", () => {
  const build = (clip: Moves, given: { [name: string]: string } = layers) => () => moving(parts(), { bones, layers: given, clips: { clip } });
  assert.throws(build({ layer: "legs", ...nod }), /the clip clip is for the layer legs, and Head is in arms\. Leave Head out of it/);
  assert.throws(build({ layer: "tail", ...nod }), /layer "tail", which is none\. The layers are legs, arms\./);
  assert.throws(build({ layer: "arms", ...nod }, {}), /there are no layers\. Say which bone each begins at/);
  assert.throws(build({ layer: "arms", ...nod }, { arms: "Tail" }), /the layer arms begins at "Tail", which is no bone/);
  assert.throws(build({ layer: "arms", ...nod }, { arms: "Head", hats: "Head" }), /both begin at Head/);
  assert.throws(build({ extras: { speed: 2 }, ...nod }), /extras in the clip clip has speed: 2/);
  assert.throws(build({ speed: -1, ...nod }), /speed in the clip clip is -1/);
});

test("two clips of different layers play together, and each goes on at its own pace", () => {
  const m = moving(parts(), { bones, layers, clips: { walk: { layer: "legs", ...walk(0.4, 0.16) }, nod: { layer: "arms", ...nod }, shake: { ...nod } } });
  assert.equal(m.long("walk+nod"), 0.5); // as long as the one that ends
  const shape = (clip: string, at: number, name: string) => [...m.at(clip, at).find((p) => p.name === name)!.shape!.mesh.co];
  assert.deepEqual(shape("walk+nod", 0.45, "legs"), shape("walk", 0.45 % 0.4, "legs"));
  // The head nods as in its own clip, and goes along with the hips.
  const [alone, over] = [shape("nod", 0.2, "head"), shape("walk+nod", 0.2, "head")];
  assert.ok(over.every((x, k) => Math.abs(x - alone[k]! + (k % 3 === 1 ? 0.03 : 0)) < 1e-6));
  assert.throws(() => m.at("nod+shake", 0), /nod and shake can't play together: both move Head/);
  assert.throws(() => m.at("walk+wave", 0), /no clip named wave/);
});

test("feet that go over the ground at another speed than the clip says are reported", () => {
  const said = (speed: number) => strays(moving(parts(), { bones, clips: { walk: walk(0.8, 0.16, speed) } })).filter((s) => /its speed is/.test(s));
  assert.deepEqual(said(0.4), []); // 0.16 m in 0.4 s
  assert.match(said(1)[0]!, /go over the ground at 0\.4\d* m\/s while they stand on it, and its speed is 1\. .* Write speed: 0\.4\d*, or make the steps longer/);
});

test("a loop whose seconds don't divide evenly still ends once", () => {
  const m = moving(parts(), { bones, clips: { walk: walk(0.48, 0.1) } });
  assert.equal(m.long("walk"), 0.48);
  glb("model", m.parts, m);
});

const close = (a: Point, b: Point) => a.forEach((x, k) => assert.ok(Math.abs(x - b[k]!) < 1e-9, `${a} is not ${b}`));

test("whereIs follows a bone and all that carries it", () => {
  const top: Point = [0, 1, 0];
  close(whereIs(bones, "Head", top), top);
  const [, y] = bones.Hips.from;
  close(whereIs(bones, "Head", top, { Hips: { move: [0, 0, 0.1], turn: [90, 0, 0] } }), [0, y, 0.1 + 1 - y]);
  // Where a hand was sent, it is.
  // A limb that was made bent stays as it is where it was made, also on a body that turned, and goes on bending the way it did.
  const own = (elbow: Point, hand: Point, end = "Hand"): Record<string, Bone> => ({ Chest: { from: [0, 1, 0], to: [0, 1.4, 0] }, Arm: { on: "Chest", from: [0.18, 1.285, 0], to: elbow }, Fore: { on: "Arm", from: elbow, to: hand }, [end]: { on: "Fore", from: hand, to: [hand[0], hand[1] - 0.03, hand[2] + 0.15] } });
  const still = (pose: { [bone: string]: Pose }) => { for (const [name, { turn }] of Object.entries(pose)) assert.ok(Math.abs(Math.abs((turn as unknown as number[][])[0]![3]!) - 1) < 1e-9, `${name} turns: ${JSON.stringify(turn)}`); };
  for (const [elbow, hand] of [[[0.29, 1, -0.06], [0.235, 0.915, 0.235]], [[0.5, 1.2, 0], [0.5, 1.2, 0.3]], [[0.2, 1, 0.2], [0.2, 0.7, -0.05]]] as [Point, Point][]) {
    still(reach(own(elbow, hand), "Hand", hand));
    still(reach(own(elbow, hand), "Hand", hand, { bend: elbow.map((x, a) => x - ([0.18, 1.285, 0][a]! + hand[a]!) / 2) as unknown as Point }));
    const Chest = { turn: [0, 90, 0] as const };
    still(reach(own(elbow, hand), "Hand", whereIs(own(elbow, hand), "Chest", hand, { Chest }), { poses: { Chest } }));
    const near = hand.map((x, a) => x + [0, 0.05, 0.02][a]!) as unknown as Point;
    close(whereIs(own(elbow, hand), "Hand", hand, reach(own(elbow, hand), "Hand", near)), near);
  }
  // A bird's knee points back.
  const bird = own([0.2, 1, -0.2], [0.2, 0.7, 0.05], "Foot");
  const lifted = reach(bird, "Foot", [0.2, 0.8, 0.05]);
  assert.ok(whereIs(bird, "Fore", [0.2, 1, -0.2], lifted)[2] < -0.2);
  close(whereIs(bones, "LeftHand", bones.LeftHand.from, reach(bones, "LeftHand", [0.2, 0.5, 0.15])), [0.2, 0.5, 0.15]);
  assert.throws(() => whereIs(bones, "Tail", top), /there is no bone "Tail"/);
});

test("what is carried hangs straight down whatever the arm does, and goes where it is told", () => {
  const body = person(1.7);
  const grip: Point = [-0.8, body.RightHand.from[1] - 0.03, 0.01];
  const below: Point = [grip[0], grip[1] - 0.3, grip[2]];
  const bones = { ...body, Lantern: { on: "RightHand", from: grip, to: below } };
  const arm = { Spine: { turn: [10, 20, -5] }, ...reach(bones, "RightHand", [-0.3, 1, 0.3], { poses: { Spine: { turn: [10, 20, -5] } }, palm: [0.3, -0.5, 1], fingers: [0, 1, 0.4] }) } as Record<string, Pose>;
  const now = (poses: Record<string, Pose>, place = below) => whereIs(bones, "Lantern", place, poses);
  const held = whereIs(bones, "RightHand", grip, arm);
  assert.ok(Math.abs(now(arm)[1] - held[1] + 0.3) > 0.1, "left alone it would tip");
  const hung = { ...arm, ...carry(bones, "Lantern", { poses: arm }) };
  close(now(hung, grip), held);
  close(now(hung), [held[0], held[1] - 0.3, held[2]]);
  // A quarter turn around x takes what is below to the back.
  close(now({ ...arm, ...carry(bones, "Lantern", { poses: arm, swing: [90, 0, 0] }) }), [held[0], held[1], held[2] - 0.3]);
  const put = { ...arm, ...carry(bones, "Lantern", { poses: arm, at: [0.2, 0.9, 0.1], turn: [0, 0, 0] }) };
  close(now(put, grip), [0.2, 0.9, 0.1]);
  close(now(put, [grip[0] + 0.1, grip[1], grip[2]]), [0.3, 0.9, 0.1]);
  // Even from a hand that is upside down.
  const over = { RightHand: { turn: [180, 0, 0] } } as Record<string, Pose>;
  const from = whereIs(bones, "RightHand", grip, over);
  close(now({ ...over, ...carry(bones, "Lantern", { poses: over }) }), [from[0], from[1] - 0.3, from[2]]);
  assert.throws(() => carry(body, "Lantern"), /no bone "Lantern".*on: "RightHand"/);
});

test("a limb pointing forward can reach and carry, even when made a little bent", () => {
  for (const y of [0, 0.04]) {
    const arm = {
      arm: { from: [0, 0, 0], to: [0, y, 1] }, elbow: { on: "arm", to: [0, 0, 2] },
      hand: { on: "elbow", to: [0, 0, 3] }, bag: { on: "hand", to: [0, -1, 3] },
    } as const;
    const poses = reach(arm, "hand", [0, 0, 1.9]);
    close(whereIs(arm, "hand", arm.elbow.to, poses), [0, 0, 1.9]);
    const grip = whereIs(arm, "hand", arm.hand.to, poses);
    close(whereIs(arm, "bag", arm.bag.to, { ...poses, ...carry(arm, "bag", { poses }) }), [grip[0], grip[1] - 1, grip[2]]);
  }
  assert.throws(() => reach(bones, "LeftHand", [0.2, 0.5, 0.15], { bend: [0, 0, 0] }), /reach: .*bend.*direction/);
});

test("an upright load stays level just short of a half turn", () => {
  const arm = { ...bones, bag: { on: "LeftHand", to: [0, 0, 0] as Point } };
  const poses = { LeftHand: { turn: [179.97, 0, 0] } } as const;
  const [x, y, z] = bones.LeftHand.to;
  const [a, b, c] = whereIs(arm, "LeftHand", [x, y, z], poses);
  close(whereIs(arm, "bag", [x, y - 1, z], { ...poses, ...carry(arm, "bag", { poses }) }), [a, b - 1, c]);
});

test("a load cannot hang on a circle of bones", { timeout: 2000 }, () => {
  const circle = { a: { on: "b", to: [0, 0, 0] }, b: { on: "a", to: [1, 0, 0] } } as const;
  assert.throws(() => carry(circle, "a"), /carry: .*circle.*hang/);
});
