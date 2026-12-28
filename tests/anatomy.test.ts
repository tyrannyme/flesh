import assert from "node:assert/strict";
import test from "node:test";
import { box, hand, join, moving, person, reach, tube, type Shape } from "../src/ts/index.ts";
import type { Point } from "../src/ts/shape.ts";
import type { Pose } from "../src/ts/motion.ts";

const bones = person(1.7);
const body = () => join(tube([bones.Hips.from, bones.Head.to], 0.1), ...["Left", "Right"].flatMap((s) => {
  const b = bones as Record<string, { from: Point; to: Point }>;
  return [tube([b[`${s}UpperArm`]!.from, b[`${s}LowerArm`]!.from, b[`${s}Hand`]!.to], 0.03), tube([b[`${s}UpperLeg`]!.from, b[`${s}LowerLeg`]!.from, b[`${s}Foot`]!.from, b[`${s}Foot`]!.to], 0.04)];
}));
const does = (pose: { [bone: string]: Pose }) => moving({ body: body() }, { bones, clips: { go: { seconds: 1, pose: () => pose } } });
const wrong = (pose: { [bone: string]: Pose }, ...says: RegExp[]) => says.forEach((r) => assert.throws(() => does(pose), r));

test("what a body can do is let through", () => {
  const turns = (all: { [bone: string]: Point[] }) => Object.fromEntries(Object.entries(all).map(([k, turn]) => [k, { turn }]));
  for (const [what, pose] of Object.entries({
    "arms down": turns({ LeftUpperArm: [[0, 0, -75]], RightUpperArm: [[0, 0, 75]] }),
    "hands up": turns({ LeftUpperArm: [[-90, 0, 0]], LeftLowerArm: [[0, -90, 0]], RightUpperArm: [[-90, 0, 0]], RightLowerArm: [[0, 90, 0]] }),
    "forearm up, sideways, palm forward": turns({ LeftLowerArm: [[0, 0, 90]], LeftHand: [[-90, 0, 0]] }),
    "sitting": turns({ LeftUpperLeg: [[-90, 0, 0]], LeftLowerLeg: [[90, 0, 0]], RightUpperLeg: [[-90, 0, 0]], RightLowerLeg: [[90, 0, 0]] }),
    "kneeling": turns({ LeftLowerLeg: [[90, 0, 0]], RightLowerLeg: [[90, 0, 0]] }),
    "turned around, on its head": { Hips: { turn: [[180, 40, 0]] } },
    "hand on the mouth": reach(bones, "RightHand", [-0.02, 1.48, 0.15]),
    "hand on the hip": reach(bones, "LeftHand", [0.19, 0.95, 0.02], { bend: [1, 0, -0.5] }),
    "arms folded": { ...reach(bones, "LeftHand", [-0.08, 1.15, 0.17]), ...reach(bones, "RightHand", [0.08, 1.2, 0.2]) },
    "reaching up": reach(bones, "RightHand", [-0.25, 1.75, 0.1]),
    "reaching far ahead": reach(bones, "LeftHand", [0.17, 1.3, 0.45]),
    "something held out on the palm": reach(bones, "LeftHand", [0.2, 1.1, 0.35], { palm: [0, 1, 0] }),
    "a stop sign": reach(bones, "RightHand", [-0.25, 1.35, 0.35], { palm: [0, 0, 1], fingers: [0, 1, 0] }),
    "a tray, elbow out": reach(bones, "LeftHand", [0.35, 1.2, 0.3], { palm: [0, 1, 0], bend: [1, -0.5, 0] }),
    "a staff": reach(bones, "RightHand", [-0.35, 1.05, 0.25], { palm: [1, 0, 0], fingers: [0, 0, 1] }),
  }))
    assert.doesNotThrow(() => does(pose as Parameters<typeof does>[0]), what);
});

test("a hand on backwards, and joints that bend the wrong way, are refused by name and moment", () => {
  const forward = reach(bones, "RightHand", [-0.2, 1.1, 0.35]);
  wrong({ ...forward, RightHand: { turn: [[180, 0, 0]] } }, /RightHand at 0 s of go is on backwards/);
  wrong({ LeftLowerArm: { turn: [[0, 0, 90]] } }, /LeftHand .* its thumb is in front of the forearm/);
  wrong({ LeftHand: { turn: [[170, 0, 0]] } }, /LeftHand .* is twisted 170° around the forearm|LeftHand .* is on backwards/);
  wrong({ LeftHand: { turn: [[0, 0, -120]] } }, /LeftHand .* is bent 120° at the wrist/);
  wrong({ LeftHand: { turn: [[0, -80, 0]] } }, /LeftHand .* is bent 80° sideways at the wrist/);
  wrong({ LeftLowerArm: { turn: [[0, 80, 0]] } }, /LeftLowerArm .* bends the wrong way at the elbow/);
  wrong({ RightUpperArm: { turn: [0, 0, 80] }, RightLowerArm: { turn: [0, -60, 0] } }, /RightLowerArm .* bends the wrong way at the elbow: the forearm goes backward/);
  wrong({ LeftLowerLeg: { turn: [-60, 0, 0] } }, /LeftLowerLeg .* bends the wrong way at the knee/);
  wrong({ Neck: { turn: [0, 70, 0] }, Head: { turn: [0, 80, 0] } }, /Head .* is turned 150° away from the chest/);
  wrong({ RightFoot: { turn: [0, 150, 0] } }, /RightFoot .* points backward/);
});

test("a hand whose palm is unknown is asked about, and one that faces along its fingers is refused", () => {
  const { palm: _, ...left } = bones.LeftHand;
  assert.match(moving({ body: body() }, { bones: { ...bones, LeftHand: left } }).notes.join(), /LeftHand is on the right way round.*palm: \[0, -1, 0\]/);
  assert.deepEqual(moving({ body: body() }, { bones }).notes, []);
  assert.throws(() => moving({ body: box(1, 1, 1) }, { bones: { hand: { from: [0, 0, 0], to: [1, 0, 0], palm: [1, 0, 0] } } }), /along its fingers/);
});

test("a hand reached to a place faces its palm where it was told, on either side", () => {
  for (const [side, x] of [["Left", 1], ["Right", -1]] as const)
    for (const [palm, fingers] of [[[0, 1, 0], [0, 0, 1]], [[0, 0, 1], [0, 1, 0]], [[-x, 0, 0], [0, 0, 1]]] as [Point, Point][]) {
      const m = does(reach(bones, `${side}Hand`, [x * 0.25, 1.2, 0.35], { palm, fingers })).bones([`${side}Hand`], "go", 0.5)[0]!;
      const now = ([a, b, c]: Point) => [0, 4, 8].map((r) => Math.round((m[r]! * a + m[r + 1]! * b + m[r + 2]! * c) * 1e6) / 1e6 + 0);
      assert.deepEqual([now([0, -1, 0]), now([x, 0, 0])], [palm.map((v) => v + 0), fingers.map((v) => v + 0)]);
      assert.deepEqual([0, 4, 8].map((r) => Math.round((m[r]! * bones[`${side}Hand`].from[0] + m[r + 1]! * bones[`${side}Hand`].from[1] + m[r + 2]! * bones[`${side}Hand`].from[2] + m[r + 3]!) * 1e6) / 1e6), [x * 0.25, 1.2, 0.35]);
    }
});

test("what is unnatural on purpose passes where it is declared, is listed, and hides nothing else", () => {
  const head = { 0: {}, 0.5: { turn: [0, 170, 0] as Point }, 1: {} };
  const make = (unnatural: unknown, more: object = {}, all?: unknown) => moving({ body: body() }, { bones, clips: { snap: { ease: false, Head: head, ...more, ...(unnatural ? { unnatural } : {}) } as never }, ...(all ? { unnatural: all as never } : {}) });
  assert.throws(() => make(undefined), /Head at 0\.5 s of snap is turned 170°.*Only where the brief itself asks/s);
  const { meant, notes } = make({ Head: { from: 0.3, to: 0.7, why: "the neck snaps" } });
  assert.deepEqual([meant.length, notes], [1, []]);
  assert.match(meant[0]!, /^Head, in snap from 0\.3 s to 0\.7 s: “the neck snaps”\. It is turned 170° away from the chest\.$/);
  // Outside the stretch, on other bones and in other clips the check goes on.
  assert.throws(() => make({ Head: { from: 0.45, to: 0.55, why: "the neck snaps" } }), /Head at 0\.\d+ s of snap/);
  assert.throws(() => make({ Head: "the neck snaps" }, { LeftLowerLeg: { 0: {}, 1: { turn: [-60, 0, 0] } } }), /^Error: moving: this body is bent as no body can be\.\n  LeftLowerLeg [^\n]*\nMend/);
  assert.match(make(undefined, {}, "a thing with no bones").meant.join(), /^the whole figure, always: .* Most of all Head, which is turned/);
  assert.match(make({ Head: "the neck snaps" }, {}, { LeftHand: "sewn on backwards" }).notes.join(), /LeftHand is declared unnatural always, “sewn on backwards”, but nothing there is/);
  assert.throws(() => make({ Head: true }), /needs a reason in words/);
  assert.throws(() => make({ Neck: "broken" }), /names "Neck", which is not measured\. What is: Head, LeftLowerArm/);
  assert.throws(() => make(undefined, {}, { Head: { from: 1, why: "the neck snaps" } }), /seconds of a clip/);
});

test("the bone at a hand's wrist is a hand, whatever it is called, and one held by its middle is left alone", () => {
  const bones = (grip: Point) => ({
    trunk: { from: [0, 1, 0], to: [0, 1.4, 0] },
    top: { from: [0, 1.5, 0], to: [0, 1.7, 0], on: "trunk" },
    bend: { from: [-0.2, 1.4, 0], to: [-0.45, 1.4, 0], on: "trunk" },
    reach: { from: [-0.45, 1.4, 0], to: [-0.7, 1.4, 0], on: "bend" },
    grip: { from: grip, to: [grip[0], grip[1] + 0.2, 0], on: "reach" },
  }) as const;
  const wrist: Point = [-0.7, 1.4, 0];
  const with_ = (glove: Shape, from: Point = wrist) => moving({ body: box(0.3, 0.5, 0.2).up(1.2).follow("trunk"), arm: tube([[-0.15, 1.4, 0], [-0.7, 1.4, 0]], 0.05, 12, { hollow: 0.01 }).follow(["bend", "reach"]), glove: glove.at(...wrist).follow("grip") }, { bones: bones(from) });
  const right = hand(0.15).flip();
  assert.ok(with_(right).body, "seen though nothing is called a hand");
  assert.throws(() => with_(hand(0.15).spin(180)), /glove is a left hand, and grip is on the right/);
  assert.throws(() => with_(right.turn("y", 70)), /grip as it was made is bent 70° sideways at the wrist.*Turn the forearm instead/s);
  assert.equal(with_(right.turn("y", 70), [-0.7, 1.7, 0]).body, undefined);
});
