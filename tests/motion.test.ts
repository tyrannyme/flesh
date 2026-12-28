// Bones, morphs and clips as scripts write them. Run with `node --test tests/motion.test.ts`.

import assert from "node:assert/strict";
import { eye } from "../src/ts/eye.ts";
import fs from "node:fs";
import test from "node:test";
import { glb, type Part } from "../src/ts/glb.ts";
import { picture } from "../src/ts/picture.ts";
import { load, MATERIAL, NORMAL, UV, WEIGHT } from "../src/ts/kernel.ts";
import { moving, sampling, type Moving } from "../src/ts/motion.ts";
import { ball, box, join, materials, rod, tube, type Point, type Shape } from "../src/ts/shape.ts";
import { morphs, read } from "../src/ts/read.ts";
import { strays } from "../src/ts/check.ts";
import { finish } from "../src/ts/finish.ts";
import { unpng } from "../src/ts/png.ts";
import { person, reach } from "../src/ts/person.ts";
import { socket } from "../src/ts/socket.ts";
import { sockets } from "../src/ts/check.ts";
import { open } from "../src/ts/read.ts";

if (process.env["FLESH_WASM"]) load(new Uint8Array(fs.readFileSync(process.env["FLESH_WASM"])));

const bones = { hip: { from: [0, 1, 0], to: [0, 0.5, 0] }, knee: { to: [0, 0, 0], on: "hip" } } as const;
const limb = () => tube([[0, 1, 0], [0, 0.8, 0], [0, 0.6, 0], [0, 0.5, 0], [0, 0.4, 0], [0, 0.2, 0], [0, 0, 0]], 0.08, 8);
const kick = { knee: { 0: {}, 1: { turn: [90, 0, 0] } } } as const;
const all = (parts: Part[]): Part[] => parts.flatMap((p) => [p, ...all(p.parts)]);
const find = (parts: Part[], name: string) => all(parts).find((p) => p.name === name)!;
const file = (m: Moving) => glb("model", m.parts, m).bytes;
const near = (a: readonly number[], b: readonly number[], by = 1e-6) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]!) < by, `${a} is not ${b}`));

test("a leg bends at its knee without being told how, and its foot goes where the bone goes", () => {
  const m = moving({ leg: limb() }, { bones, clips: { kick } });
  const { low, high } = find(m.at("kick", 1), "leg").shape!.bounds;
  near([low[2], high[1]], [-0.5, 1], 1e-3);
  assert.ok(low[1] > 0.38, "the shin is level");
  near(find(m.at("kick", 0), "leg").shape!.bounds.low, limb().bounds.low);
});

test("what a shape says of bones and morphs stays with it when it is joined, cut, moved and finished", () => {
  const said = (s: Shape) => s.follow((p) => (p[1] > 0.5 ? { hip: 1 } : { knee: 3 }));
  const eye = ball(0.05, 8).at(0, 0.9, 0.1).morph("blink", ([x, y, z]) => [x, 0.9 + (y - 0.9) * 0.1, z]);
  const cut = said(limb()).cut(box(0.05, 0.05, 1).up(0.25));
  const one = join(cut, eye.follow("hip"), rod([0, 0.1, 0], [0, 0.1, 0.4], 0.02).follow("knee"));
  for (const parts of [{ one }, finish({ one }, 0.4)]) {
    const m = moving(parts, { bones, clips: { kick, wink: { one: { 0: {}, 0.2: { blink: 1 } } } } });
    const s = find(m.parts, "one").shape!;
    const pull = s.mesh.layers.find((l) => l.id === WEIGHT)!;
    const at = s.points;
    let mixed = 0;
    for (let v = 0; v < at.length; v++) {
      const [hip, knee] = pull.data.subarray(v * 2, v * 2 + 2);
      assert.ok(Math.abs(hip! + knee! - 1) < 1e-9);
      if (Math.abs(at[v]![1] - 0.5) > 0.11) near([hip!, knee!], at[v]![1] > 0.5 ? [1, 0] : [0, 1]);
      else mixed++;
    }
    assert.ok(mixed < at.length / 2);
    const shut = find(m.at("wink", 0.2), "one").shape!.points;
    const lids = at.flatMap((p, v) => (Math.hypot(p[0], p[1] - 0.9, p[2] - 0.1) < 0.051 ? [Math.abs(shut[v]![1] - 0.9)] : []));
    near([Math.max(...lids)], [0.005], 1e-3);
  }
});

test("a morph turns and flips with its shape", () => {
  const s = box(1, 1, 1).morph("long", ([x, y, z]) => [x > 0 ? x + 1 : x, y, z]);
  const reach = (t: Shape) => find(moving({ t }, { clips: { go: { t: { 0: {}, 1: { long: 1 } } } } }).at("go", 1), "t").shape!.bounds;
  near(reach(s.flip()).low, [-1.5, -0.5, -0.5]);
  near(reach(s.turn("y", 90)).low, [-0.5, -0.5, -1.5]);
  near(reach(s.move(([x, y, z]) => [2 * x, y, z])).high, [3, 0.5, 0.5]);
});

test("a part held by one bone hangs on it, and moves stiffly", () => {
  const m = moving({ leg: limb(), boot: box(0.1, 0.1, 0.3).follow("knee") }, { bones, clips: { kick } });
  assert.ok(find(find(m.parts, "knee").parts, "boot"));
  near(find(m.at("kick", 1), "boot").shape!.size, [0.1, 0.3, 0.1]);
});

test("with clips, too, a part hangs on a part, in chains, and goes wherever that goes", () => {
  const chest = box(1, 0.5, 0.7).up(0.25);
  const lid = box(1, 0.1, 0.7).up(0.55).pivot(0, 0.5, -0.35);
  const knob = ball(0.05, 8).at(0, 0.6, 0.35).pivot(0, 0.6, 0.35);
  const ring = ball(0.03, 8).at(0, 0.6, 0.42);
  const parts = { ring: ring.follow("knob"), chest, lid, knob: knob.follow("lid"), spot: socket([0, 0.6, 0]).follow("knob") };
  const open = { lid: { 0: {}, 1: { turn: [-90, 0, 0] } } } as const;
  const m = moving(parts, { clips: { open } });
  assert.deepEqual(m.parts.map((p) => p.name), ["chest", "lid"]);
  assert.deepEqual(find(m.parts, "lid").parts.map((p) => p.name), ["knob"]);
  assert.deepEqual(find(m.parts, "knob").parts.map((p) => p.name), ["ring", "spot"]);
  // Shut they are where they were made, and open they went with the lid: 0.42 + 0.35 in front of the hinge is now above it.
  near(find(m.at("open", 0), "ring").shape!.middle, [0, 0.6, 0.42]);
  near(find(m.at("open", 1), "ring").shape!.middle, [0, 1.27, -0.45], 1e-6);
  // Each still moves by itself, on top of that.
  const twice = moving(parts, { clips: { open: { ...open, knob: { 0: {}, 1: { move: [0.1, 0, 0] } } } } });
  near(find(twice.at("open", 1), "ring").shape!.middle, [0.1, 1.27, -0.45], 1e-6);
  // On a bone, with an arm of its own to turn.
  const held = moving({ leg: limb(), shoe: ball(0.1, 8).follow("knee"), lace: ball(0.02, 8).at(0, 0, 0.1).follow("shoe") }, { bones, clips: { kick } });
  assert.deepEqual(find(held.parts, "shoe").parts.map((p) => p.name), ["lace"]);
  near(find(held.at("kick", 1), "lace").shape!.middle, [0, 0.4, -0.5], 1e-6);
  // A group carries too, and what hangs on something outside its group leaves it.
  const cart = moving({ cart: { bed: box(1, 0.2, 1).up(0.5), tail: ball(0.1, 8).at(2, 0, 0).follow("pole") }, pole: ball(0.1, 8).at(2, 0.3, 0), sign: ball(0.1, 8).up(1).follow("cart") }, { clips: { go: { cart: { 0: {}, 1: { move: [0, 0, 1] } } } } });
  near(find(cart.at("go", 1), "sign").shape!.middle, [0, 1, 1]);
  near(find(cart.at("go", 1), "tail").shape!.middle, [2, 0, 0]);
  // Where a part and its group have one name, it is the part.
  const lamp = moving({ lamp: { lamp: ball(0.1, 8).follow("knee"), foot: ball(0.1, 8).follow("hip") }, spot: socket([0, 0, 0]).follow("lamp") }, { bones });
  assert.deepEqual(find(lamp.parts, "lamp").parts.map((p) => p.name), ["spot"]);
  // The file has it as the script does.
  const back = read(file(m));
  near(all(back).find((p) => p.name === "ring")!.shape!.middle, [0, 0.6, 0.42], 1e-5);
  assert.throws(() => moving({ lid: lid.follow("knob"), knob: knob.follow("lid") }, { clips: {} }), /follows .*, which follows .* One of them must stand by itself/);
  assert.throws(() => moving({ leg: limb(), lace: ball(0.02, 8).follow("leg") }, { bones }), /lace follows leg, which bends\. Let it follow a bone: hip, knee\. Or let it ride on the skin/);
  assert.throws(() => moving({ chest, lid: lid.follow((p) => (p[0] > 0 ? { chest: 1 } : undefined)) }, { bones }), /only a whole part can hang on it/);
  assert.throws(() => moving({ a: { lid }, b: { lid }, knob: knob.follow("lid") }, { clips: {} }), /2 parts have that name\. Say which: "a\.lid", "b\.lid"/);
});

test("keys ease, unless the clip says not to", () => {
  const go = (ease?: boolean) => moving({ lid: box(1, 1, 1) }, { clips: { go: { ...(ease === undefined ? {} : { ease }), lid: { 0: {}, 1: { move: [0, 1, 0] } } } } });
  const height = (m: Moving, t: number) => find(m.at("go", t), "lid").shape!.middle[1];
  near([height(go(), 0.2), height(go(), 0.5), height(go(false), 0.2)], [0.104, 0.5, 0.2]);
});

test("a moving model gives the same file twice", () => {
  const make = () => file(moving(finish({ leg: limb(), boot: box(0.2, 0.1, 0.3).round(0.03).follow("knee") }, 0.3), { bones, clips: { kick } }));
  assert.deepEqual(make(), make());
});

test("what can't move says why, and what to write", () => {
  const leg = limb();
  const no = (make: () => unknown, ...words: RegExp[]) => assert.throws(make, (e: Error) => (words.forEach((w) => assert.match(e.message, w)), true));
  no(() => moving({ loop: leg }), /part can't be named "loop"/);
  no(() => moving({ leg }, { bones: { loop: { from: [0, 0, 0], to: [0, 1, 0] } } }), /bone can't be named "loop"/);
  no(() => moving({ leg }, { bones, clips: { go: { knee: [{}, { turn: [9, 0, 0] }] } } }), /list of poses.*seconds: 0\.8, knee/);
  no(() => moving({ leg }, { bones, clips: { go: { seconds: -1, knee: { 0: {} } } } }), /seconds in the clip go is -1/);
  no(() => moving({ leg, moon: ball(0.1).up(9) }, { bones }), /moon reaches .* m away from every bone/, /moon\.follow\("hip"\)/);
  no(() => moving({ leg: leg.follow("ankle") }, { bones }), /leg follows "ankle", which is no bone and no part/, /hip, knee/);
  no(() => moving({ leg }, { bones, clips: { go: { loop: true, ...kick } } }), /loops, but knee ends in another pose/);
  no(() => moving({ leg }, { bones, clips: { go: { leg: { 0: { turn: [1, 0, 0] } } } } }), /leg bends with the bones/);
  no(() => moving({ leg }, { bones, clips: { go: { toe: { 0: {} } } } }), /"toe", which is no part and no bone/);
  no(() => moving({ leg }, { bones, clips: { go: { leg: { 0: { smile: 1 } } } } }), /has "smile"/, /leg\.morph\("smile"/);
  no(() => leg.morph("turn", (p) => p), /means something else in a clip/);
});

test("a figure that hangs in the air for a while is told, and a jump, a short hop and one that lands nowhere are not", () => {
  const leg = join(box(0.2, 0.1, 0.3).up(0.05), box(0.1, 1, 0.1).up(0.6));
  const hung = (high: number, seconds: number, end = 0.7) =>
    strays(moving({ leg }, { bones: { Leg: { from: [0, 1, 0], to: [0, 0.1, 0] } }, clips: { sit: { seconds, pose: (t: number) => ({ Leg: { move: [0, high * Math.max(0, Math.sin((Math.PI * (t - 0.2)) / (end - 0.2))), 0] } }) } } } as never)).filter((s) => s.includes("too low for a jump"));
  assert.match(hung(0.03, 1.6).join(), /In the clip sit, nothing touches the ground from 0\.[34]\d? to 1\.\d+ s, and it hangs 0\.0[23]\d* m above it/);
  assert.deepEqual(hung(0.5, 1.2), []);
  assert.deepEqual(hung(0.03, 0.3), []);
  assert.deepEqual(hung(0.03, 1.6, 1.4), []);
});

test("a foot that slides while it stands is told, and a step, a loop and a thing without bones are not", () => {
  const foot = box(0.2, 0.1, 0.3).up(0.05);
  const leg = box(0.1, 1, 0.1).up(0.6);
  const to = (y: number, z: number) => ({ move: [0, y, z] as const });
  const slid = (body: object, loop = false, bones: object = { Leg: { from: [0, 1, 0], to: [0, 0.1, 0] } }) =>
    strays(moving({ body: join(foot, leg) }, { ...(bones ? { bones } : {}), clips: { sit: { loop, seconds: 2, pose: (t: number) => ({ [bones ? "Leg" : "body"]: (body as (t: number) => object)(t) }) } } } as never)).filter((s) => s.includes("over the ground"));
  assert.match(slid((t: number) => to(0, 0.5 * t)).join(), /body slides 0\.\d+ m over the ground from 0 to/);
  assert.deepEqual(slid((t: number) => to(0.2 * Math.abs(Math.sin(Math.PI * 4 * t)), 0.5 * t)), []);
  assert.deepEqual(slid((t: number) => to(0, 0.5 * Math.sin(2 * Math.PI * t)), true), []);
  assert.deepEqual(slid((t: number) => to(0, 0.5 * t), false, 0 as never), []);
});

test("feathers that a clip presses into one plane are told, and not those that only meet in passing", () => {
  const low = box(1, 0.1, 1).up(0.05).color("#223355");
  const top = box(0.5, 0.06, 0.5).up(0.09).color("#dd8844");
  const down = { move: [0, -0.02, 0] as const };
  const said = (clip: object) => strays(moving({ low, top }, { clips: { fold: { top: clip as never } } })).filter((s) => s.includes("one plane"));
  assert.match(said({ 0: down, 1: down }).join(), /In the clip fold, low and top press into one plane/);
  assert.deepEqual(said({ 0: {}, 0.4: {}, 0.5: down, 0.6: {}, 1: {} }), []);
});

test("a clip that sinks a part or pulls one off says so, and a hop does not", () => {
  const body = box(0.4, 1, 0.3).up(0.5);
  const arm = rod([0.1, 0.8, 0], [0.7, 0.8, 0], 0.05).pivot(0.2, 0.8, 0);
  const foot = box(0.2, 0.1, 0.5).up(0.05);
  const there = (x: number, y: number) => ({ 0: {}, 0.5: { move: [x, y, 0] as const }, 1: {} });
  const said = (clip: object) => strays(moving({ body, arm, foot }, { clips: { clip: clip as never } }));
  assert.deepEqual(said({ arm: { 0: {}, 0.5: { turn: [0, 0, 40] }, 1: {} } }), []);
  assert.deepEqual(said({ body: there(0, 0.3), arm: there(0, 0.3), foot: there(0, 0.3) }), []);
  assert.deepEqual(said({ foot: there(0, -0.08) }), ["In the clip clip, foot goes 0.08 m into the ground, at 0.5 s."]);
  assert.deepEqual(said({ arm: there(0.3, 0) }), ["In the clip clip, arm comes off body, by 0.2 m at 0.5 s."]);
  // A walk that keeps its feet in the air from start to end is no hop, and what hangs in the air as it is made may.
  const up = { 0: { move: [0, 0.3, 0] as const } };
  assert.match(said({ body: up, arm: up, foot: up }).join(), /nothing ever touches the ground: the lowest point stays 0\.3 m above it/);
  assert.deepEqual(strays(moving({ body: body.up(1) }, { clips: { fly: { body: up } } })), []);
  // A clip that is said to fly may leave the ground and sink below it.
  assert.deepEqual(said({ air: true, body: up, arm: up, foot: up }), []);
  assert.deepEqual(said({ air: true, foot: there(0, -0.08) }), []);
  assert.deepEqual(said({ air: true, arm: there(0.3, 0) }), ["In the clip clip, arm comes off body, by 0.2 m at 0.5 s."]);
  // What is said to fly free may, and nothing else.
  const free = (loose: string) => strays(moving({ body, arm: { left: arm }, foot }, { loose, clips: { clip: { left: there(0.3, 0), foot: there(0, -0.08) } } }));
  assert.deepEqual(free("arm"), ["In the clip clip, foot goes 0.08 m into the ground, at 0.5 s."]);
  assert.throws(() => free("sparks"), /loose names "sparks".*arm\.left/);
  assert.deepEqual(strays(moving({ body }, { loose: "body", clips: { clip: { body: there(0, -0.3) } } })), []);
});

test("a finished file is read at a second of a clip, or with one morph on, as the script has it", () => {
  const face = box(1, 1, 1).morph("long", ([x, y, z]) => [x > 0 ? x + 1 : x, y, z]).at(0, 3, 0).follow("hip");
  const wink = { face: { 0: {}, 0.5: { long: 1 } } };
  const m = moving({ leg: limb(), face }, { bones, clips: { kick, wink } });
  const bytes = file(m);
  const at = (parts: Part[], name: string) => find(parts, name).shape!.bounds;
  for (const second of [0, 0.3, 0.77, 1, 5]) {
    const [ours, wanted] = [at(read(bytes, { clip: 0, at: second }), "leg"), at(m.at("kick", Math.min(second, m.long("kick"))), "leg")];
    near([...ours.low, ...ours.high], [...wanted.low, ...wanted.high], 1e-3);
  }
  near(at(read(bytes, { morph: "long" }), "face").high, [1.5, 3.5, 0.5]);
  near(at(read(bytes), "face").high, [0.5, 3.5, 0.5]);
  const [long] = morphs(bytes);
  assert.deepEqual([long!.name, long!.meshes, Math.round(long!.reach * 1e4) / 1e4], ["long", ["face"], 1]);
  assert.throws(() => read(bytes, { clip: 7 }), /no clip 7/);
});

test("a finished file's faces look the way they are turned, however a clip or a script turns them", () => {
  const lid = box(1, 0.2, 0.6).pivot(0, 0, 0);
  const bytes = file(moving({ lid }, { clips: { open: { lid: { 0: {}, 1: { turn: [70, 20, 0] } } } } }));
  const turned = find(read(bytes, { clip: 0, at: 1 }), "lid").shape!;
  for (const shape of [turned, turned.turn([1, 2, 3], 50), turned.scale(-1, 2, 0.5)]) {
    const { co, corners, layers } = shape.mesh;
    const ways = layers.find((l) => l.id === NORMAL)!.data;
    for (let c = 0; c < corners.length; c += 3) {
      const [a, b, d] = [0, 1, 2].map((k) => [0, 1, 2].map((x) => co[corners[c + k]! * 3 + x]!)) as [number[], number[], number[]];
      const [u, v] = [b.map((x, k) => x - a[k]!), d.map((x, k) => x - a[k]!)] as [number[], number[]];
      const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
      near([...ways.subarray(c * 3, c * 3 + 3)], n.map((x) => x / Math.hypot(...n)), 1e-4);
    }
  }
});

test("a list of poses is spread over the clip, and a time may be written with any number of zeros", () => {
  const leg = limb();
  const go = (knee: object) => moving({ leg }, { bones, clips: { go: { loop: true, seconds: 0.8, knee } as never } }).clips[0]!.tracks;
  const [a, b]: [Point, Point] = [[10, 0, 0], [50, 0, 0]];
  const keys = go({ 0: { turn: a }, 0.4: { turn: b }, 0.8: { turn: a } });
  assert.deepEqual(go([{ turn: a }, { turn: b }]), keys);
  assert.deepEqual(go({ "0.000": { turn: a }, "0.40": { turn: b }, "0.800": { turn: a } }), keys);
});

test("a part may have the name of a bone: turns are the bone's, and morphs the part's", () => {
  const hip = limb().morph("fat", ([x, y, z]) => [x * 2, y, z * 2]);
  const made = moving({ hip }, { bones, clips: { go: { hip: { 0: {}, 1: { turn: [20, 0, 0] } } }, swell: { hip: { 0: {}, 1: { fat: 1 } } } } });
  const names = (p: typeof made.parts): string[] => p.flatMap((x) => [x.name, ...names(x.parts)]);
  assert.deepEqual(names(made.parts).sort(), ["hip", "hip mesh", "knee"]);
  assert.equal(made.clips[0]!.tracks[0]!.part, "hip");
  assert.equal(made.clips[1]!.tracks[0]!.part, "hip mesh");
});

test("one walk fits two people: their feet stay where the clip puts them, and their hands carry a socket", () => {
  for (const b of [person(1.8), person(1, { LeftUpperLeg: [0.07, 0.35, 0], LeftLowerLeg: [0.07, 0.2, 0], LeftFoot: [0.07, 0.05, -0.01] })]) {
    const foot = b.LeftFoot.from;
    const Hips = { move: [0.01, -0.05, 0.02], turn: [4, 20, 0] } as const;
    const m = moving(
      { shoe: box(0.1, 0.06, 0.1).at(...foot).pivot(...foot).follow("LeftFoot"), glove: box(0.08, 0.08, 0.08).at(...b.RightHand.from).pivot(...b.RightHand.from).follow("RightHand"), socket_grip: socket(b.RightHand.from, [0, 1, 0]).follow("RightHand") },
      { bones: b, clips: { walk: { loop: true, seconds: 0.5, pose: (t: number) => ({ Hips, ...reach(b, "LeftFoot", [foot[0], foot[1] + 0.02, foot[2] + 0.1 * Math.cos(2 * Math.PI * t)], { poses: { Hips } }) }) }, lower: { RightUpperArm: { 0: {}, 1: { turn: [[0, 0, 90], [0, 0, 0]] } } } } },
    );
    for (const t of [0, 0.2, 0.4]) {
      const { low, high } = find(m.at("walk", t), "shoe").shape!.bounds;
      near([0, 1, 2].map((a) => (low[a]! + high[a]!) / 2), [foot[0], foot[1] + 0.02, foot[2] + 0.1 * Math.cos(4 * Math.PI * t)], 1e-4);
      near([high[0] - low[0], high[1] - low[1], high[2] - low[2]], [0.1, 0.06, 0.1], 1e-4);
    }
    const shoulder = b.RightUpperArm.from;
    const hand = find(m.at("lower", 1), "glove").shape!.bounds;
    near([(hand.low[0] + hand.high[0]) / 2, (hand.low[1] + hand.high[1]) / 2], [shoulder[0], shoulder[1] - (shoulder[0] - b.RightHand.from[0])], 1e-5);
    const bytes = file(m);
    near(find(read(bytes, { clip: 1, at: 1 }), "glove").shape!.bounds.low, hand.low, 1e-5);
    const { parts, skeletons } = open(bytes);
    const [grip, ...more] = sockets(parts, skeletons.flatMap((s) => s.bones)).filter((s) => s.name.startsWith("socket"));
    near(grip!.at, b.RightHand.from, 1e-6);
    assert.equal(more.length, 0);
  }
  assert.throws(() => reach(person(1.7), "LeftFoot", [0, 0, 1]), /LeftFoot can't get to \[0, 0, 1\].*the limb is .* long/);
  assert.throws(() => moving({ a: box(1, 1, 1), s: socket([0, 0, 0]).follow("tail") }), /s follows "tail", which is no part/);
});

test("what a lid covers only while it is shut is light once it is open, and what stays covered stays dark", () => {
  const chest = join(box(0.6, 0.02, 0.4), box(0.6, 0.3, 0.02).at(0, 0.15, 0.19), box(0.6, 0.3, 0.02).at(0, 0.15, -0.19), box(0.02, 0.3, 0.4).at(0.29, 0.15, 0), box(0.02, 0.3, 0.4).at(-0.29, 0.15, 0));
  const lid = box(0.6, 0.02, 0.4).at(0, 0.31, 0).pivot(0, 0.3, -0.2);
  const model = finish({ chest: chest.color("#8a5a34"), lid: lid.color("#8a5a34") }, 0.3, { size: 256 });
  /** How open the inside of the bottom is on average, by the picture, from 0 to 1. */
  const inside = (parts: Part[]) => {
    const { mesh } = parts.find((p) => p.name === "chest")!.shape!;
    const of = (id: number) => mesh.layers.find((l) => l.id === id)!.data;
    const made = materials[of(MATERIAL)[0]!]!;
    assert.ok(made.shaded);
    const { width, rgba } = unpng(made.finish!.png);
    const seen: number[] = [];
    for (let f = 0; f + 1 < mesh.starts.length; f++) {
      const all = Array.from({ length: mesh.starts[f + 1]! - mesh.starts[f]! }, (_, k) => mesh.starts[f]! + k);
      if (!all.every((c) => Math.abs(mesh.co[mesh.corners[c]! * 3 + 1]! - 0.01) < 1e-6)) continue;
      const [u, v] = [0, 1].map((k) => all.reduce((n, c) => n + of(UV)[c * 2 + k]!, 0) / all.length) as [number, number];
      seen.push(rgba[(Math.floor((1 - v) * width) * width + Math.floor(u * width)) * 4]! / 255);
    }
    assert.ok(seen.length);
    return Math.max(...seen);
  };
  const turn = (by: number) => moving(model, { clips: { move: { lid: { 0: {}, 1: { turn: [by, 0, 0] } } } } });
  const [open, shut] = [turn(-110), turn(-0.5)];
  assert.ok(inside(shut.still) < 0.1, `${inside(shut.still)}`);
  assert.ok(inside(open.still) > 0.3, `${inside(open.still)}`);
  // The same in the file, whose reader takes over how open each place is.
  assert.ok(inside(read(file(open))) > 0.3);
});

test("parts with more and with fewer morphs can be drawn together", () => {
  const cube = (x: number) => box(0.2, 0.2, 0.2).at(x, 0.1, 0);
  const wide = (s: Shape) => s.scale(1.1);
  const m = moving({ one: cube(0).morph("a", wide(cube(0))), two: cube(1).morph("a", wide(cube(1))).morph("b", wide(cube(1))).morph("c", wide(cube(1))) }, { clips: { go: { one: { 0: {}, 1: { a: 1 } } } } });
  const { rgb } = picture(m.at("go", 1), { size: 48 });
  assert.ok(new Set(rgb).size > 10);
});

test("a clip keeps its last pose until the second it says, also with only a look", () => {
  const s = box(1, 1, 1);
  const m = moving({ s }, { clips: { wait: { seconds: 60, s: { 0: {}, 1: { move: [0, 1, 0] } } } } });
  assert.equal(m.long("wait"), 60);
  assert.equal(Array.from(open(file(m)).clips[0]!.tracks[0]!.times).at(-1), 60);
  near(m.at("wait", 30)[0]!.shape!.middle, [0, 1, 0], 1e-6);
  assert.equal(moving({ eyes: eye(0.1) }, { clips: { see: { seconds: 2, look: [0, 0, 1] } } }).long("see"), 2);
});

test("keys must be different seconds in the file and sampled poses must fit", () => {
  const s = box(1, 1, 1);
  assert.throws(() => moving({ s }, { clips: { blink: { s: { 1: {}, 1.000000001: { scale: 2 } } } } }), /blink.*different seconds/);
  assert.throws(() => moving({ s }, { clips: { wait: { seconds: 1e20, pose: () => ({}) } } }), /wait.*shorter/);
});

test("a hanging part keeps dots in its name and two parts cannot have one path", () => {
  const lid = box(1, 1, 1);
  const ring = ball(0.1).follow("lid");
  const m = moving({ lid, kit: { "Ring.Á": ring } }, { clips: { turn: { "kit.Ring.Á": { 0: {}, 1: { move: [0, 1, 0] } } } } });
  assert.equal(read(file(m))[0]!.parts[0]!.name, "Ring.Á");
  assert.throws(() => moving({ "kit.lid": lid, kit: { lid: lid.up(2) } }), /kit\.lid.*same path/);
  assert.throws(() => moving({ lid, kit: { ring } }, { clips: { go: { kit: { 0: {}, 1: { move: [0, 1, 0] } } } } }), /kit.*no parts.*follow/);
});

test("a root part is a full path even when another group uses its name", () => {
  const lid = box(1, 1, 1);
  const m = moving({ lid, case: { lid: lid.up(2) } }, { clips: { lift: { lid: { 0: {}, 1: { move: [0, 1, 0] } } } } });
  const [top, group] = read(file(m), { clip: 0, at: 1 });
  near(top!.shape!.middle, [0, 1, 0]);
  near(group!.parts[0]!.shape!.middle, [0, 2, 0]);
});

test("another part moving cannot hide malformed keys in a mood", () => {
  const arm = box(1, 1, 1);
  const face = arm.morph("up", arm.up(1));
  for (const mood of [{ 0: null, 1: { up: 1 } }, { later: {} }, {}])
    assert.throws(() => moving({ arm, face }, { clips: { go: { arm: { 0: {}, 1: { scale: 2 } }, mood: mood as never } } }), /mood in the clip go.*seconds and morphs/);
});

test("a repeated pose still names its first time in each clip", () => {
  const body = box(0.4, 1, 0.3).up(0.5);
  const arm = rod([0.1, 0.8, 0], [0.7, 0.8, 0], 0.05);
  const out = { move: [0.3, 0, 0] as const };
  const clip = { arm: { 0: {}, 0.25: out, 0.75: out, 1: {} } };
  assert.deepEqual(strays(moving({ body, arm }, { clips: { left: clip, right: clip } })), [
    "In the clip left, arm comes off body, by 0.2 m at 0.25 s.",
    "In the clip right, arm comes off body, by 0.2 m at 0.25 s.",
  ]);
});

test("names repeated under one carrier keep their paths and script order", () => {
  const peg = box(0.1, 0.1, 0.1);
  const latch = peg.follow("lid");
  const m = moving({ lid: peg, left: { latch }, right: { latch }, pin: peg.follow("lid") }, { clips: { lift: { lid: { 0: {}, 1: { move: [0, 1, 0] } } } } });
  assert.deepEqual(find(m.parts, "lid").parts.map((p) => p.name), ["left latch", "right latch", "pin"]);
  near(find(find(m.at("lift", 1), "left").parts, "latch").shape!.middle, [0, 1, 0]);
});

test("checking a clip reuses only rigid parts whose world transform stays put", () => {
  const cube = box(1, 1, 1);
  const m = moving({ fixed: cube, lid: cube, knob: cube.follow("lid") }, { clips: { lift: { lid: { 0: {}, 1: { move: [0, 1, 0] } } } } });
  const at = sampling(m);
  const first = at("lift", 0), next = at("lift", 1);
  assert.equal(find(first, "fixed").shape, find(next, "fixed").shape);
  assert.notEqual(find(first, "knob").shape, find(next, "knob").shape);
  assert.deepEqual(all(next).map((p) => p.shape?.mesh), all(m.at("lift", 1)).map((p) => p.shape?.mesh));
});
