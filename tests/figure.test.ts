// What figures are made of: folds, hanging sleeves, eyes, and bones that a shape names. Run with `node --test tests/figure.test.ts`.

import { strict as assert } from "node:assert";
import { test } from "node:test";
import fs from "node:fs";
import { glb } from "../src/ts/glb.ts";
import { read } from "../src/ts/read.ts";
import { load } from "../src/ts/kernel.ts";
import { check, strays } from "../src/ts/check.ts";
import { ball, blend, box, eye, join, moving, person, rod, tube, type Point, type Shape } from "../src/ts/index.ts";

if (process.env["FLESH_WASM"]) load(new Uint8Array(fs.readFileSync(process.env["FLESH_WASM"])));

const far = (a: readonly number[], b: readonly number[]) => Math.hypot(...a.map((x, k) => x - b[k]!));
const shapeOf = (parts: { name: string; shape?: unknown }[], name: string) => parts.find((p) => p.name === name)!.shape as ReturnType<typeof ball>;

test("a sleeve that names its bones bends with them, and not with the robe or the hand beside it", () => {
  const bones = person(1.7);
  const along = Array.from({ length: 13 }, (_, k): Point => [0.18 + 0.04 * k, 1.36, 0]);
  const sleeve = tube(along, 0.08, 16).follow(["LeftLowerArm", "LeftUpperArm"]);
  const robe = tube([[0, 0, 0], [0, 0.5, 0], [0, 1, 0], [0, 1.45, 0]], 0.17);
  const at = shapeOf(moving({ robe, sleeve }, { bones, clips: { lift: { LeftUpperArm: { 0: {}, 1: { turn: [0, 0, 30] } }, Chest: { 0: {} }, LeftHand: { 0: {}, 1: { turn: [0, 0, 90] } } } } }).at("lift", 1), "sleeve");
  // All of it turned stiffly around the shoulder, so every distance stayed.
  const [now, before] = [at.points, sleeve.points];
  for (let k = 1; k < now.length; k++) assert.ok(Math.abs(far(now[0]!, now[k]!) - far(before[0]!, before[k]!)) < 1e-6);
  assert.throws(() => moving({ sleeve: sleeve.follow(["LeftUpperArm", "Tail"]) }, { bones }), /follows "Tail", which is no bone/);
});

test("folds keep the ridges where the shape was, and grow deep toward one end", () => {
  const path: Point[] = [[0, 1, 0], [0, 0.5, 0], [0, 0, 0]];
  for (const sharp of [false, true]) {
    const robe = tube(path, 0.2, 10, { folds: { count: 7, depth: [0, 0.3], sharp } });
    const at = (y: number) => robe.points.filter((p) => Math.abs(p[1] - y) < 1e-9).map((p) => Math.hypot(p[0], p[2]));
    assert.equal(at(0).length, 28);
    assert.ok(Math.min(...at(1)) > 0.198);
    assert.ok(Math.abs(Math.min(...at(0)) - 0.14) < 0.002 && Math.max(...at(0)) > 0.198);
  }
  assert.throws(() => tube(path, 0.2, 12, { folds: { count: 7, depth: 1.2 } }), /past the middle/);
});

test("a hollow sleeve hangs down below its path, and is one closed skin", () => {
  const path: Point[] = [[0, 0, 0], [0.2, 0, 0], [0.35, 0, 0.1], [0.4, 0, 0.3]];
  const sleeve = tube(path, [[0.05, 0.05, 0.05], [0.06, 0.04, 0.2]], 16, { hollow: 0.01 });
  assert.ok(Math.abs(sleeve.bounds.high[1] - 0.05) < 0.011 && Math.abs(sleeve.bounds.low[1] + 0.2) < 0.011);
  // Every edge has one face on each side.
  const { starts, corners } = sleeve.mesh;
  const edges = new Set<string>();
  for (let f = 0; f + 1 < starts.length; f++) for (let c = starts[f]!; c < starts[f + 1]!; c++) edges.add(`${corners[c]} ${corners[c + 1 < starts[f + 1]! ? c + 1 : starts[f]!]}`);
  for (const e of edges) assert.ok(edges.has(e.split(" ").reverse().join(" ")));
});

test("eyes look at a hand wherever it goes, jump there, and still blink", () => {
  const bones = person(1.7);
  const eyes = eye(0.04, { apart: 0.12, lid: "#e0a883" }).at(0, 1.62, 0.1).follow("Head");
  const model = moving({ body: box(0.2, 1.4, 0.2).up(0.7).follow("Hips"), eyes }, {
    bones,
    clips: { see: { look: { 0: "ahead", 1: "LeftHand" }, eyes: { 1: {}, 1.5: { blink: 1 }, 2: {} }, Head: { 0: {}, 2: { turn: [0, 25, 0] } }, LeftUpperArm: { 0: { turn: [0, -80, 0] }, 2: { turn: [0, -50, 0] } } } },
  });
  // The front of the first ball, and its middle.
  const start = eyes.points;
  const front = start.findIndex((p) => far(p, [0.06, 1.62, 0.14]) < 1e-9);
  const rear = start.findIndex((p) => far(p, [0.06, 1.62, 0.06]) < 1e-9);
  const looks = (t: number) => {
    const now = shapeOf(model.at("see", t), "eyes").points;
    const [a, b] = [now[front]!, now[rear]!];
    return { from: [0, 1, 2].map((k) => (a[k]! + b[k]!) / 2), way: [0, 1, 2].map((k) => a[k]! - b[k]!) };
  };
  const hand = [0, 1, 2].map((k) => (bones.LeftHand.from[k]! + bones.LeftHand.to[k]!) / 2);
  const shoulder = bones.LeftUpperArm.from;
  const spun = (d: number) => { const a = (d * Math.PI) / 180; return [shoulder[0] + (hand[0]! - shoulder[0]) * Math.cos(a), hand[1]!, (hand[0]! - shoulder[0]) * Math.sin(a)]; };
  const off = (t: number, d: number) => {
    const { from, way } = looks(t);
    // Two eyes look side by side, so from the middle between them.
    const mid = [from[0]! - 0.06 * Math.cos((t * 12.5 * Math.PI) / 180), from[1]!, from[2]! + 0.06 * Math.sin((t * 12.5 * Math.PI) / 180)];
    const to = spun(d).map((x, k) => x - mid[k]!);
    return (Math.acos(to.reduce((s, x, k) => s + x * way[k]!, 0) / Math.hypot(...to) / Math.hypot(...way)) * 180) / Math.PI;
  };
  assert.ok(looks(0).way[0]! / looks(0).way[2]! < 1e-6);
  assert.ok(off(2, 50) < 1.5, `${off(2, 50)}`);
  // Mirrored, an eye still looks to the left with the others.
  const one = eye(0.04, { lid: "#e0a883" }).at(0.06, 0, 0);
  const both = moving({ eyes: join(one, one.flip()) }, { clips: { left: { look: [1, 0, 2] } } }).at("left", 0)[0]!.shape as ReturnType<typeof ball>;
  const ahead = both.points.filter((_, k) => far(join(one, one.flip()).points[k]!, [join(one, one.flip()).points[k]![0] > 0 ? 0.06 : -0.06, 0, 0.04]) < 1e-9);
  assert.equal(ahead.length, 2);
  assert.ok(ahead[0]![0] > 0.06 && ahead[1]![0] > -0.06);
  assert.throws(() => moving({ b: box(1, 1, 1) }, { clips: { a: { look: [0, 0, 1] } } }), /has no eyes/);
});

test("all that goes into something in a clip is told in one line, with the words that say it is meant", () => {
  const bones = { Body: { from: [0, 0, 0], to: [0, 1, 0] }, Head: { on: "Body", from: [0, 1, 0], to: [0, 1.5, 0] }, ...Object.fromEntries([1, 2, 3].map((k) => [`F${k}`, { on: "Body", from: [0.6, 0.6 + k * 0.25, 0], to: [0.6, 0.8 + k * 0.25, 0] }])) } as const;
  const plates = [1, 2, 3].map((k) => box(0.3, 0.15, 0.1).at(0.6, 0.7 + k * 0.25, 0).follow(`F${k}`));
  const model = (tucks: string[]) => moving({ owl: join(box(0.4, 1, 0.4).up(0.5).follow("Body"), box(0.3, 0.9, 0.3).up(1.35).follow("Head"), ...plates) }, { bones: bones as never, clips: { stand: { tucks, Head: { 0: {}, 0.5: { move: [0.42, 0, 0] }, 1: {} } } } });
  const told = (tucks: string[]) => strays(model(tucks)).filter((s) => s.includes(" into "));
  assert.equal(told([]).length, 1);
  assert.match(told([])[0]!, /So do .*; .*tucks: \["F\d","F\d","F\d"\]\.$/);
  assert.match(told(["F1", "F3"])[0]!, /tucks: \["(F2|Head)"\]\.$/);
  assert.deepEqual(told(["F1", "F2", "F3"]), []);
});

test("an arm that goes through the body in a clip is told, and one that hangs beside it is not", () => {
  const bones = person(1.7);
  const along = Array.from({ length: 10 }, (_, k): Point => [0.12 + 0.06 * k, 1.36, 0]);
  const model = (turn: Point, tucks?: string | string[]) => moving(
    { body: tube([[0, 0.8, 0], [0, 1, 0], [0, 1.2, 0], [0, 1.45, 0]], 0.11, 20).follow(["Hips", "Spine", "Chest"]), sleeve: tube(along, 0.05, 12).follow(["LeftUpperArm", "LeftLowerArm"]) },
    { bones, clips: { down: { ...(tucks && { tucks }), LeftUpperArm: { 0: {}, 1: { turn } } } } },
  );
  const bad = strays(model([0, 0, -115])).filter((s) => s.includes(" into "));
  assert.equal(bad.length, 1);
  assert.match(bad[0]!, /^In the clip down, (sleeve goes .* into body|body goes .* into sleeve) at/);
  assert.deepEqual(strays(model([0, 0, -75])).filter((s) => s.includes(" into ")), []);
  // What a clip tucks away on purpose is not told, nor what hangs on it. A tuck of what goes into nothing is.
  for (const tucks of ["LeftUpperArm", ["LeftShoulder"], "sleeve"]) assert.deepEqual(strays(model([0, 0, -115], tucks)).filter((s) => s.includes(" into ")), []);
  assert.equal(strays(model([0, 0, -115], "LeftFoot")).filter((s) => s.includes(" into ")).length, 2);
  assert.match(strays(model([0, 0, -75], ["LeftUpperArm"])).join(), /tucks names LeftUpperArm, and it goes into nothing/);
  assert.throws(() => model([0, 0, -75], "Wing"), /tucks in the clip down names "Wing", which is no part and no bone/);
});

test("a person of three heads has a big head, a low waist and arms clear of the body, and places of your own win", () => {
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
  const b = person(1.2, { heads: 3, LeftHand: [0.5, 0.7, 0] });
  near(b.Head.to[1] - b.Head.from[1], 0.4);
  near(b.Spine.from[1], 1.2 * 0.45);
  assert.deepEqual(b.LeftHand.from, [0.5, 0.7, 0]);
  assert.deepEqual(b.RightHand.from, [-0.5, 0.7, 0]);
  const same = person(1.7, { heads: 7.5 }), usual = person(1.7);
  for (const name of Object.keys(usual) as (keyof typeof usual)[]) same[name].from.forEach((x, a) => assert.ok(Math.abs(x - usual[name].from[a]!) < 1e-3, name));
  assert.throws(() => person(1.2, { heads: 1 }), /3 heads tall/);
});

test("an elbow that pokes out of its sleeve is told, and the hand at the open end is not", () => {
  const bones = person(1.7);
  const sleeve = tube(Array.from({ length: 12 }, (_, k): Point => [0.12 + 0.048 * k, 1.36, 0]), 0.055, 16, { hollow: 0.008 }).follow(["LeftUpperArm", "LeftLowerArm"]);
  const model = (from: number) => {
    const arm = tube(Array.from({ length: 10 }, (_, k): Point => [from + ((0.8 - from) * k) / 9, 1.36, 0]), 0.03, 12).follow(["LeftLowerArm", "LeftHand"]);
    return moving({ sleeve, arm }, { bones, clips: { bend: { LeftLowerArm: { 0: {}, 1: { turn: [0, -95, 0] } }, LeftHand: { 0: {}, 1: { turn: [0, -30, 0] } } } } });
  };
  assert.match(strays(model(0.2)).join(), /arm comes .* out through sleeve/);
  assert.doesNotMatch(strays(model(0.47)).join(), /out through/);
});

test("a thigh that cuts a tunic open is told, but not under one that goes with the thighs, nor where it leaves the trunk", () => {
  const bones = person(1.8);
  const { from, to } = bones.LeftUpperLeg;
  const thigh = tube(Array.from({ length: 9 }, (_, k): Point => [from[0], from[1] + 0.02 + ((to[1] - from[1]) * k) / 8, 0]), 0.09, 14).follow(["LeftUpperLeg", "LeftLowerLeg"]);
  const down = (low: number) => tube(Array.from({ length: 9 }, (_, k): Point => [0, 1.2 + ((low - 1.2) * k) / 8, 0]), Array.from({ length: 9 }, (_, k): [number, number] => [0.17 + 0.006 * k, 0.11 + 0.002 * k]), 24, { hollow: 0.008 });
  const told = (over: ReturnType<typeof tube>) => strays(moving({ over, thigh }, { bones, clips: { step: { LeftUpperLeg: { 0: {}, 1: { turn: [-25, 0, 0] } } } } })).filter((s) => s.includes("out through"));
  const tunic = down(from[1] - 0.2);
  assert.match(told(tunic.follow(["Hips", "Spine"])).join(), /^In the clip step, thigh comes .* out through over .* Let over go with the thighs too/);
  assert.deepEqual(told(tunic.follow(["Hips", "Spine", "LeftUpperLeg", "RightUpperLeg"])), []);
  assert.deepEqual(told(down(from[1] - 0.06).follow(["Hips", "Spine"])), []);
});

test("an animal whose legs are skins of their own gets a word, and one that is a single skin doesn't", () => {
  const body = ball(0.3).scale(1, 1, 2).up(0.8), leg = (x: number, z: number) => rod(0.8, 0.08).at(x, 0.4, z);
  const legs = { ForeL: leg(0.15, 0.35), ForeR: leg(-0.15, 0.35), HindL: leg(0.15, -0.35), HindR: leg(-0.15, -0.35) };
  const said = (parts: Record<string, Shape>, moves = true) => check(Object.entries(parts).map(([name, shape]) => ({ name, shape, parts: [] })), undefined, moves).ideas.filter((s) => s.includes("skins of their own"));
  assert.match(said({ body, ...legs }).join(), /^ForeL, ForeR and 2 more are skins of their own, pushed into body\. .*blend\(radius, body, …\)/);
  assert.deepEqual(said({ body: blend(0.05, body, join(...Object.values(legs))) }), []);
  assert.deepEqual(said({ seat: body, ...legs }, false), []);
});

test("a belly that is shared out to the legs by hand is told when it is drawn out into points, and one left to its bones is not", () => {
  const bones = { Body: { from: [0, 1, -0.6], to: [0, 1, 0.6] }, Leg: { on: "Body", from: [0, 0.9, 0.4], to: [0, 0, 0.4] } } as const;
  const barrel = tube(Array.from({ length: 13 }, (_, k): Point => [0, 1, -0.7 + (1.4 * k) / 12]), 0.3, 16);
  const leg = tube(Array.from({ length: 10 }, (_, k): Point => [0, k / 10, 0.4]), 0.1, 12);
  const animal = join(barrel, leg).remesh(0.06);
  const told = (body: typeof animal) => strays(moving({ body }, { bones, clips: { walk: { Leg: { 0: {}, 1: { turn: [40, 0, 0] } } } } })).filter((s) => s.includes("drawn out"));
  assert.match(told(animal.follow(([, y, z]) => (y < 0.8 && z > -0.5 ? { Leg: 1 } : { Body: 1 })))[0] ?? "", /^In the clip walk, the skin of body is drawn out by .* follow different bones/);
  assert.deepEqual(told(animal), []);
});

test("an arm that goes through the wall of a hollow helmet is told, and a hand that reaches in by its opening is not", () => {
  const bones = { ...person(1.7), Held: { from: [0, 0.4, 0.5], to: [0, 0.5, 0.5], on: "Hips" } } as const;
  const helmet = tube([0.26, 0.28, 0.35, 0.42, 0.48, 0.54].map((y): Point => [0, y, 0.5]), 0.14, 24, { hollow: 0.008 }).follow("Held");
  const arm = tube(Array.from({ length: 14 }, (_, k): Point => [0.14 + 0.05 * k, 1.36, 0]), 0.035, 12).follow(["LeftUpperArm", "LeftLowerArm", "LeftHand"]);
  const told = (move: Point) => strays(moving({ helmet, arm }, { bones, clips: { hold: { Held: { 0: { move }, 1: { move } } } } })).filter((s) => s.includes(" into "));
  // Its wall crosses the arm, and the hand lies in the hollow.
  assert.match(told([0.72, 0.96, -0.5]).join(), /^In the clip hold, arm goes 0.(0[89]|1)\d* m into helmet at/);
  assert.deepEqual(told([0.72, 0.4, -0.5]), []);
});

test("a body with a thousand scales in two parts, over two bones, is looked through in a moment", () => {
  const bones = { trunk: { from: [0, 0, 0], to: [0, 1, 0] }, neck: { to: [0, 2, 0], on: "trunk" } } as const;
  const scales = (r: number) =>
    join(...Array.from({ length: 1000 }, (_, k) => box(0.03, 0.05, 0.01).at(0, 0, r).spin(k * 137.5).up(0.05 + (k / 1000) * 1.9).follow(k < 500 ? "trunk" : "neck")));
  const model = moving({ body: rod(2, 0.3).follow("trunk"), under: scales(0.32), over: scales(0.4), arm: rod(0.6, 0.05).at(0, 1.2, 0.6).follow("neck") }, {
    bones, clips: { nod: { seconds: 1, neck: { 0: {}, 1: { turn: [50, 0, 0] } } } } });
  const from = process.cpuUsage().user;
  assert.ok(strays(model).length < 9);
  // It takes about a second. When it listed which piece may lie across which, it never came to an end.
  assert.ok(process.cpuUsage().user - from < 10e6);
});

test("turning an eye in its socket is allowed, sliding it out while looking is still reported", () => {
  const body = ball(0.2, 32).scale(1, 1, 0.85).up(0.3).follow(([, y]) => y > 0.24 ? { Head: 1 } : { Body: 1 });
  const pupil = eye(0.07, { size: 0.92 }).at(0, 0.32, 0.12).follow("Head");
  const look: Point = [0.8, 0.4, 1];
  const figure = moving({ body, pupil }, {
    bones: { Body: { from: [0, 0, 0], to: [0, 0.22, 0] }, Head: { on: "Body", from: [0, 0.22, 0], to: [0, 0.4, 0] } },
    clips: { glance: { seconds: 1, look }, loose: { look, pupil: { 0: {}, 1: { move: [0, 0, 0.06] } } } },
  });
  const warnings = strays(figure).filter((s) => s.includes("out through"));
  assert.equal(warnings.length, 1);
  assert.match(warnings[0]!, /clip loose, pupil comes .* out through body/);
});

test("a lid closes at the corners without flat triangles throughout a blink in a GLB", () => {
  for (const options of [{}, { open: 1, lean: 35 }, { open: 0, lean: -20 }]) {
    const shape = eye(0.05, { lid: "#bc8256", ...options });
    assert.equal(shape.measure().openEdges, 0);
    const motion = moving({ eye: shape }, { clips: { blink: { eye: { 0: {}, 1: { blink: 1 } } } } });
    const { bytes } = glb("test", motion.parts, motion);
    for (const at of [0, 0.5, 1]) {
      const { points, mesh: { corners } } = read(bytes, { clip: 0, at })[0]!.shape!;
      for (let i = 0; i < corners.length; i += 3) {
        const a = points[corners[i]!]!, b = points[corners[i + 1]!]!, c = points[corners[i + 2]!]!;
        const [x, y, z] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const [u, v, w] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const area = Math.hypot(y * w - z * v, z * u - x * w, x * v - y * u) / 2;
        assert.ok(area >= 1e-12, `triangle ${i / 3} at ${at} s has area ${area}`);
      }
    }
  }
});
