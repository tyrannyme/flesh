import assert from "node:assert/strict";
import test from "node:test";
import { ball, box, join, model, moving, person, rod, showBones, tube } from "../src/ts/index.ts";
import { glb } from "../src/ts/glb.ts";
import { surfaces } from "../src/ts/read.ts";

const leg = tube([[0, 0, 0], [0, 0.35, 0], [0, 0.5, 0], [0, 0.65, 0], [0, 1, 0]], 0.1);
const pair = join(leg.right(0.1), leg.left(0.1));
const bones = {
  one: { from: [0.085, 1, 0], to: [0.085, 0.5, 0] }, tip: { on: "one", to: [0.085, 0, 0] },
  two: { from: [-0.085, 1, 0], to: [-0.085, 0, 0] },
} as const;
const old = () => model(glb("pair", [{ name: "legs", shape: pair, parts: [] }]).bytes);

test("bind puts a skeleton and clips on a finished shape, keeping close legs apart", () => {
  const parts = old();
  const make = () => {
    const move = moving(parts, { bones, clips: { step: { tip: { 0: {}, 1: { turn: [-80, 0, 0] } } } } });
    return glb("legs", move.parts, move).bytes;
  };
  const file = make();
  assert.deepEqual(make(), file);
  assert.equal(surfaces(file).json.skins[0].joints.length, 3);
  const pose = model(file, { clip: "step", at: 1 }).legs!;
  assert.ok(pose.points.some(([x, , z]) => x > 0 && Math.abs(z) > 0.4));
  assert.ok(pose.points.every(([x, , z]) => x > -0.01 || Math.abs(z) < 0.11));
  assert.deepEqual(Object.keys(parts), ["legs"]);
});

test("binding again starts with the visible skin, its forms and any explicit attachments", () => {
  const was = moving({ legs: pair.morph("stretch", pair.scale(1, 2, 1)) }, { bones,
    clips: { step: { tip: { 0: {}, 1: { turn: [20, 0, 0] } } } } });
  const before = model(glb("pair", was.parts, was).bytes);
  const motion = moving(before, { bones: { post: { from: [0, 0, 0], to: [0, 1, 0] } },
    parts: { legs: before.legs!.morph("wide", before.legs!.scale(2, 1, 1)), dot: box(0.01, 0.01, 0.01).follow("post") },
    clips: { grow: { legs: { 0: {}, 1: { stretch: 1, wide: 1 } }, post: { 0: {}, 1: { move: [1, 0, 0] } } } } });
  const file = glb("new", motion.parts, motion).bytes;
  const end = model(file, { clip: "grow", at: 1 });
  assert.equal(surfaces(file).json.skins[0].joints.length, 1);
  assert.deepEqual(motion.clips.map((c) => c.name), ["grow"]);
  assert.ok(Math.abs(end.legs!.size[0] - 0.8) < 1e-5);
  assert.equal(end.legs!.size[1], 2);
  assert.equal(end.dot!.middle[0], 1);
});

test("binding names a loose piece and a misplaced bone and explains how to hold them", () => {
  const parts = old();
  const badge = box(0.06, 0.06, 0.06).at(0, 0.5, 0.25);
  const bind = { ...bones, spare: { from: [10, 0, 0], to: [11, 0, 0] } } as const;
  const out = moving(parts, { bones: bind, parts: { badge } });
  assert.match(out.notes.join(), /badge.*\[.*\].*follow/);
  assert.match(out.notes.join(), /spare.*no points.*inside/);
  assert.doesNotMatch(moving(parts, { bones, parts: { badge: badge.follow("two") } }).notes.join(), /badge/);
  assert.throws(() => moving(parts, { bones: bind, parts: { missing: null } }), /missing/);
});

test("one pin holds a whole loose piece without pulling the skin beside it", () => {
  const badge = box(0.04, 0.04, 0.04).at(0, 0.55, 0.2);
  const all = join(pair, badge).follow(([x, , z]) => x > 0 && z > 0.21 ? { post: 1 } : undefined);
  const bind = { ...bones, post: { from: [0, 0, 0], to: [0, 1, 0], bends: false } } as const;
  const loaded = model(glb("all", [{ name: "all", shape: join(pair, badge), parts: [] }]).bytes);
  const motion = moving(loaded, { bones: bind, parts: { all }, clips: { slide: { post: { 0: {}, 1: { move: [1, 0, 0] } } } } });
  const moved = motion.at("slide", 1)[0]!.shape!;
  assert.equal(moved.points.filter(([x]) => x > 0.5).length, badge.points.length);
  assert.ok(moved.points.every(([x, , z]) => (x > 0.5) === (z > 0.15)));
});

test("person finds the hands of a standing figure, out, down or in between", () => {
  for (const [x, y] of [[0.48, 0.78], [0.36, 0.5], [0.15, 0.39]] as const) {
    const arms = rod([0.1, 0.78, 0], [x, y, 0], 0.025).mirror();
    const legs = rod(0.52, 0.04).stand().right(0.057).mirror();
    const skin = join(arms, legs, rod(0.36, 0.09).up(0.62), rod(0.1, 0.03).up(0.82), ball(0.08).up(0.92));
    const file = glb("figure", [{ name: "body", shape: skin.front(0.2), parts: [] }]).bytes;
    const parts = model(file);
    const fit = person(parts);
    assert.ok(Math.abs(fit.LeftHand.to[0] - x) < 0.05);
    assert.ok(Math.abs(fit.LeftHand.to[1] - y) < 0.05);
    assert.ok(Math.abs(fit.LeftLowerLeg.from[2] - 0.2) < 0.01);
    assert.equal(fit.RightHand.to[0], -fit.LeftHand.to[0]);
    assert.ok(showBones(parts, fit).size[0] > skin.size[0]);
    assert.ok(moving(parts, { bones: fit }).skeletons.length);
    const elbow = [0.24, 0.66, 0.2] as const;
    assert.deepEqual(person(parts.body!, { LeftLowerArm: elbow }).LeftUpperArm.to, elbow);
  }
});

test("person explains why a model needs manual placement", () => {
  assert.throws(() => person({ crate: box(1, 1, 1) }), /crate.*standing figure.*LeftUpperArm/);
  assert.throws(() => person({}), /standing figure/);
});

test("a matching rig keeps its takes and an expression survives different bones", () => {
  const made = moving({ legs: pair.morph("stretch", pair.scale(1, 2, 1)) }, { bones, clips: {
    step: { tip: { 0: {}, 1: { turn: [20, 0, 0] } } },
    grow: { legs: { 0: {}, 1: { stretch: 1 } } },
  } });
  const saved = model(glb("legs", made.parts, made).bytes);
  const next = moving(saved, { bones });
  assert.deepEqual(next.clips.map((c) => c.name), ["step", "grow"]);
  assert.equal(next.at("grow", 1)[0]!.shape!.size[1], 2);
  const other = moving(saved, { bones: { pin: { from: [0, 0, 0], to: [0, 1, 0] } } });
  assert.deepEqual(other.clips.map((c) => c.name), ["grow"]);
  assert.match(other.notes.join(), /step.*tip/);
  const file = glb("legs", other.parts, other).bytes;
  assert.equal(model(file, { clip: "grow", at: 1 }).legs!.size[1], 2);
  assert.equal(moving(saved, { bones, clips: { step: null } }).clips.length, 1);
  assert.throws(() => moving(saved, { bones, parts: { legs: saved.legs!.morph("stretch", saved.legs!.scale(1, 2, 1)) } }), /already has the morph/);
});

test("a socket on a part that now bends follows the skin near it", () => {
  const saved = model(glb("leg", [{ name: "leg", shape: leg, parts: [
    { name: "socket_tip", place: { at: [0, 0, 0] }, parts: [] },
  ] }]).bytes);
  const move = moving(saved, { bones: { upper: { from: [0, 1, 0], to: [0, 0.5, 0] }, lower: { on: "upper", to: [0, 0, 0] } },
    clips: { step: { lower: { 0: {}, 1: { turn: [90, 0, 0] } } } } });
  const end = move.places("step", 1).get("upper.lower.socket_tip")!;
  assert.ok(Math.abs(end[11]! + 0.5) < 1e-6);
});

test("a rigid assembly takes its fasteners along, unless the script says otherwise", () => {
  const beam = join(box(0.5, 0.1, 0.1).right(0.25), box(0.04, 0.04, 0.04).right(0.55));
  const saved = model(glb("lift", [{ name: "arm", shape: beam, parts: [] }]).bytes);
  const bones = { Arm: { from: [0, 0, 0], to: [0.5, 0, 0] }, Grab: { on: "Arm", to: [0.7, 0, 0] } } as const;
  const clips = { open: { Grab: { 0: {}, 1: { move: [0, 1, 0] } } } } as const;
  const height = (attach?: Record<string, string>) => moving(saved, { bones, clips, attach }).at("open", 1)[0]!.shape!.middle[1];
  assert.equal(height(), 0);
  assert.equal(height({ arm: "Grab" }), 1);
});

test("a broad head follows the last bone above a short sloping neck", () => {
  const head = ball(0.27, 32).scale(1, 1.1, 1).at(0, 0.66, 0.44);
  const old = model(glb("panda", [{ name: "head", shape: head, parts: [] }]).bytes);
  const motion = moving(old, { bones: {
    neck: { from: [0, 0.48, 0.24], to: [0, 0.61, 0.39] },
    skull: { on: "neck", to: [0, 0.67, 0.6] },
  }, clips: { lift: { skull: { 0: {}, 1: { move: [0, 0.1, 0] } } } } });
  const end = motion.at("lift", 1)[0]!.shape!.points;
  const tips = old.head!.points.flatMap(([, y], i) => y > 0.91 ? [end[i]![1] - y] : []);
  assert.ok(tips.length && Math.min(...tips) > 0.08);
});

test("a rigid panel can reach another bone without bending towards it", () => {
  const panel = box(1, 0.05, 0.2);
  const parts = model(glb("panel", [{ name: "panel", shape: panel, parts: [] }]).bytes);
  const bones = {
    hinge: { from: [0, -0.03, 0], to: [0, 0.03, 0] },
    left: { from: [-0.5, 0.04, 0], to: [-0.5, 0.12, 0] },
    right: { from: [0.5, 0.04, 0], to: [0.5, 0.12, 0] },
  } as const;
  const motion = moving(parts, { bones, clips: { slide: { hinge: { 0: {}, 1: { move: [0, 1, 0] } } } } });
  const end = motion.at("slide", 1)[0]!.shape!;
  assert.ok(end.bounds.low[1] > 0.97);
  assert.throws(() => moving(parts, { bones: { hinge: bones.hinge, left: bones.left } }), /away from every bone/);
});
