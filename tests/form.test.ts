// Forms made anew: subdivide, remesh, relax, simplify and blend. Run with `node --test tests/form.test.ts`.

import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { ball, blend, box, join, loft, material, mesh, plate, rock, rod, star, type Point } from "../src/ts/index.ts";
import { carried, materials, type Shape } from "../src/ts/shape.ts";
import { load, COLOR, MATERIAL, NORMAL, SHARP, UV } from "../src/ts/kernel.ts";
import { glb } from "../src/ts/glb.ts";
import { read } from "../src/ts/read.ts";
import { partsOf } from "../src/ts/script.ts";

if (process.env["FLESH_WASM"]) load(new Uint8Array(fs.readFileSync(process.env["FLESH_WASM"])));

const triangles = (s: Shape) => s.mesh.corners.length - 2 * (s.mesh.starts.length - 1);
const gold = material("gold", "#e0a83c", { metal: 1 });
/** Gold below and painted red above, held by two bones, with a morph that lifts its top. */
const body = () =>
  join(ball(0.5, 32).of(gold), ball(0.3, 24).up(0.6).color("#ff0000"))
    .follow((p) => ({ hip: p[1] < 0.5 ? 1 : 0, head: p[1] < 0.5 ? 0 : 1 }))
    .morph("stretch", ([x, y, z]) => [x, y > 0.5 ? y + 0.4 : y, z]);

function layer(s: Shape, name: string) {
  const l = s.mesh.layers.find((l) => carried(l.id)?.name === name);
  assert.ok(l, `${name} is lost`);
  return l.data;
}
/** What the shape says of its highest and lowest points is what `body` said of them. */
function keeps(s: Shape) {
  const at = s.points;
  const top = at.reduce((b, p, i) => (p[1] > at[b]![1] ? i : b), 0);
  const low = at.reduce((b, p, i) => (p[1] < at[b]![1] ? i : b), 0);
  const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 0.02, `${what}: ${a}, not ${b}`);
  near(layer(s, "head")[top]!, 1, "the head holds the top");
  near(layer(s, "hip")[top]!, 0, "the hip lets go of the top");
  near(layer(s, "hip")[low]!, 1, "the hip holds the bottom");
  near(layer(s, "stretch")[top * 3 + 1]!, 0.4, "the morph lifts the top");
  near(layer(s, "stretch")[low * 3 + 1]!, 0, "and not the bottom");
  const { starts, corners, layers } = s.mesh;
  const made = layers.find((l) => l.id === MATERIAL)!.data;
  const color = layers.find((l) => l.id === COLOR)!.data;
  let seen = 0;
  for (let f = 0; f + 1 < starts.length; f++) {
    for (let c = starts[f]!; c < starts[f + 1]!; c++) {
      if (corners[c] === low) assert.equal(materials[made[f]!]!.name, "gold", ++seen + " faces at the bottom");
      if (corners[c] === top) assert.ok(++seen && materials[made[f]!]!.name === "" && color[c * 4]! > 0.99 && color[c * 4 + 1]! < 0.01, "the top is red");
    }
  }
  assert.ok(seen > 4);
}

test("remesh, relax and simplify keep colours, materials, bones and morphs in their places", () => {
  const one = body().remesh(0.03);
  keeps(one);
  keeps(body().relax(2));
  keeps(one.relax(3));
  const few = one.simplify(400);
  assert.ok(triangles(few) <= 400 && triangles(few) > 300);
  keeps(few);
});

test("remesh makes one skin around parts that overlap", () => {
  const s = join(box(1, 1, 1), box(1, 1, 1).right(0.5)).remesh(0.1);
  assert.ok(s.size.every((x, a) => Math.abs(x - [1.5, 1, 1][a]!) < 0.11), `${s.size}`);
  // Nothing of the walls inside: every point is near the outside.
  for (const [x, y, z] of s.points) assert.ok(Math.max(Math.abs(x - 0.25) - 0.25, Math.abs(y), Math.abs(z)) > 0.4 , `${[x, y, z]}`);
});

test("a morph of a relaxed shape goes to the relaxed form of where it went", () => {
  const turn = ([x, y, z]: readonly [number, number, number]) => [x * 2, y + x, z] as const;
  const a = rock(1, 3).morph("lean", turn).relax(4);
  const b = rock(1, 3).move(turn).relax(4).points;
  const d = layer(a, "lean");
  a.points.forEach((p, v) => p.forEach((x, k) => assert.ok(Math.abs(x + d[v * 3 + k]! - b[v]![k]!) < 1e-12)));
});

test("a morph takes the same shape placed in another way, and refuses another shape", () => {
  const [stem, leaf] = [rod(0.4, 0.02).subdivide(2, 1), ball(0.1, 8)];
  const up = join(stem, leaf.up(0.5));
  const limp = join(stem.along([[0, 0, 0], [0.2, 0.1, 0], [0.3, -0.1, 0]]), leaf.at(0.3, -0.2, 0));
  const d = layer(up.morph("limp", limp), "limp");
  up.points.forEach((p, v) => p.forEach((x, k) => assert.ok(Math.abs(x + d[v * 3 + k]! - limp.points[v]![k]!) < 1e-12)));
  assert.throws(() => up.morph("limp", join(leaf, stem)), /joined in another way. Make both from the same pieces/);
  assert.throws(() => up.morph("limp", leaf), /the other shape has \d+ points/);
});

test("what can't be done is refused, with what to write instead", () => {
  const painted = ball(0.5).paint(([, y]) => (y > 0 ? "#ff0000" : "#0000ff"), 128);
  assert.throws(() => painted.remesh(0.05), /has a picture, which can't follow .* Remesh first/);
  assert.ok(painted.simplify(100).mesh.layers.length === painted.mesh.layers.length);
  assert.throws(() => mesh([[0, 0, 0], [1, 0, 0], [0, 0, 1]], [[0, 1, 2]]).remesh(0.1), /has a hole/);
  assert.throws(() => box(1, 1, 1).remesh(0.0001), /too small .* Try 0.005/);
  assert.throws(() => box(1, 1, 1).remesh(0), /too small/);
  assert.throws(() => box(1, 0.01, 1).at(0, 0.05, 0).remesh(0.1), /as thick .* Try 0.0025/);
  assert.throws(() => box(1, 1, 1).simplify(3), /can't go below 4 triangles/);
  assert.throws(() => box(1, 1, 1).relax(0), /whole number/);
  const small = box(1, 1, 1);
  assert.equal(small.simplify(12), small);
});

/** A post of four rings, gold below and red above, held by two bones, with a morph that lifts its top and a picture on it. */
const post = () => {
  const ring = (y: number, w: number): Point[] => [[w, y, w], [w, y, -w], [-w, y, -w], [-w, y, w]];
  return loft([ring(0, 0.3), ring(0.4, 0.5), ring(0.8, 0.4), ring(1.2, 0.3)]);
};

test("subdivide keeps colours, materials, bones, morphs and pictures in their places", () => {
  const s = join(post().of(gold), post().scale(0.5).up(1.4).color("#ff0000"))
    .follow((p) => ({ hip: p[1] < 1.3 ? 1 : 0, head: p[1] < 1.3 ? 0 : 1 }))
    .morph("stretch", ([x, y, z]) => [x, y > 1.3 ? y + 0.4 : y, z]);
  keeps(s.subdivide(2));
  assert.equal(triangles(s.subdivide(2)), 2 * 4 * s.mesh.corners.length);
  const painted = post().paint(([, y]) => (y > 0.6 ? "#ff0000" : "#0000ff"), 128);
  const soft = painted.subdivide(1);
  const uv = (of: Shape) => of.mesh.layers.find((l) => l.id === UV)!.data;
  // Each corner of the cage is the same corner of its first piece, and stays where it was in the picture.
  const { starts } = painted.mesh;
  for (let f = 0; f + 1 < starts.length; f++)
    for (let c = starts[f]!; c < starts[f + 1]!; c++) for (const k of [0, 1]) assert.equal(uv(soft)[(c * 4 + (c - starts[f]!)) * 2 + k], uv(painted)[c * 2 + k]);
});

test("a morph of a subdivided shape goes to the subdivided form of where it went", () => {
  const turn = ([x, y, z]: readonly [number, number, number]) => [x * 2, y + x, z] as const;
  const sharp = (p: Point) => (p[1] > 1.1 ? 1 : 0.4);
  const a = post().morph("lean", turn).subdivide(2, sharp);
  const b = post().move(turn).subdivide(2, ([x, y, z]) => sharp([x / 2, y - x / 2, z])).points;
  const d = layer(a, "lean");
  a.points.forEach((p, v) => p.forEach((x, k) => assert.ok(Math.abs(x + d[v * 3 + k]! - b[v]![k]!) < 1e-12)));
});

test("edges stay sharp where a script says so", () => {
  const cube = box(1, 1, 1);
  const free = cube.subdivide(3);
  const foot = cube.subdivide(3, ([, y]) => (y < -0.49 ? 1 : 0));
  const half = cube.subdivide(3, () => 0.5);
  assert.ok(free.bounds.low[1] > -0.43 && Math.abs(foot.bounds.low[1] + 0.5) < 1e-12);
  assert.ok(Math.abs(foot.bounds.high[1] - free.bounds.high[1]) < 0.01);
  assert.equal(foot.mesh.layers.find((l) => l.id === SHARP)!.data.reduce((a, b) => a + b), 2 * 4 * 8);
  assert.ok(!half.mesh.layers.some((l) => l.id === SHARP));
  const corner = (s: Shape) => Math.max(...s.points.map((p) => p[0] + p[1] + p[2]));
  assert.ok(corner(free) < 0.8 && corner(half) > 1 && corner(half) < 1.4, `${corner(free)} ${corner(half)}`);
  // Both ends lie in the place, and the middle doesn't: the edges from left to right stay soft.
  assert.equal(cube.subdivide(1, ([x]) => (Math.abs(x) > 0.4 ? 1 : 0)).mesh.layers.find((l) => l.id === SHARP)!.data.reduce((a, b) => a + b), 2 * 8 * 2);
});

test("subdivide refuses what nobody wants, with the number", () => {
  assert.throws(() => box(1, 1, 1).subdivide(8), /8 times make 786,432 triangles, and 200,000 is the most. Write .subdivide\(7\) for 196,608/);
  assert.throws(() => ball(1, 400).subdivide(1), /1 time makes .* few faces/);
  assert.throws(() => box(1, 1, 1).subdivide(0), /whole number from 1 to 8/);
  assert.throws(() => box(1, 1, 1).subdivide(1, () => 2), /sharp gave 2 at .* from 0 to 1/);
});

test("plate refuses an outline that crosses itself, and says where", () => {
  assert.throws(() => plate([[0, 0], [2, 2], [2, 0], [0, 2]], 1), /near \(1, 1\): the side from point 1 to 2 and the one from 3 to 4/);
  assert.throws(() => plate([[0, 0], [2, 0], [0, 1], [2, 1]], 1), /2 to 3 and the one from 4 to 1/);
  // Sides that touch, turn back or lie on each other are no crossing.
  assert.ok(plate([[0, 0], [1, 1], [2, 0], [2, 2], [1, 1], [0, 2]], 1));
  assert.ok(star(5, 1, 0.4, 0.1));
});

/** Edges with one face only. */
const open = (s: Shape) => {
  const { corners, starts } = s.mesh;
  const seen = new Set<string>();
  for (let f = 0; f + 1 < starts.length; f++) for (let c = starts[f]!; c < starts[f + 1]!; c++) seen.add(`${corners[c]},${corners[c + 1 < starts[f + 1]! ? c + 1 : starts[f]!]}`);
  return [...seen].filter((k) => !seen.has(k.split(",").reverse().join())).length;
};
/** How far the skin reaches from the middle line, at a height. */
const waist = (s: Shape, y: number, near = 0.02) => Math.max(...s.points.filter((p) => Math.abs(p[1] - y) < near).map(([x, , z]) => Math.hypot(x, z)));

test("blend makes one closed skin, thicker where shapes meet, and the same on both sides", () => {
  const arm = box(0.5, 0.15, 0.15).right(0.4);
  const s = blend(0.1, ball(0.3, 24), arm, arm.flip("x"), [ball(0.1, 12).up(0.33), 0.02]);
  assert.equal(open(s), 0);
  assert.ok(Math.abs(s.size[0] - 1.3) < 0.005, `${s.size}`);
  const at = new Set(s.points.map((p) => p.join()));
  for (const [x, y, z] of s.points) assert.ok(at.has([-x, y, z].join()) || x === 0, `${[x, y, z]} has no twin`);
  assert.deepEqual(s.mesh.co, blend(0.1, ball(0.3, 24), arm, arm.flip("x"), [ball(0.1, 12).up(0.33), 0.02]).mesh.co);
});

test("shapes joined first don't flow into each other, and each may have a radius of its own", () => {
  const [low, high] = [ball(0.3, 24), ball(0.2, 24).up(0.4)];
  const neck = (s: Shape) => waist(s, 0.27);
  const [plain, soft, small, joined] = [blend(0, low, high), blend(0.1, low, high), blend(0.1, low, [high, 0.02]), blend(0.1, join(low, high))].map(neck) as [number, number, number, number];
  assert.ok(soft > plain + 0.01, `${soft} is no wider than ${plain}`);
  assert.ok(small < plain + 0.006 && joined < plain + 0.003, `${[plain, small, joined]}`);
});

test("blend keeps colours, materials, bones and morphs in their places", () => {
  const hold = (s: Shape) => s.follow((p) => ({ hip: p[1] < 0.5 ? 1 : 0, head: p[1] < 0.5 ? 0 : 1 }));
  const high = hold(ball(0.3, 24).up(0.6).color("#ff0000")).morph("stretch", ([x, y, z]) => [x, y > 0.5 ? y + 0.4 : y, z]);
  keeps(blend(0.02, body()));
  keeps(blend(0.05, hold(ball(0.5, 32).of(gold)), high));
});

test("where shapes of two colours meet, the colour fades over the radius, or ends in a line with fade: 0", () => {
  const of = (fade?: number) => {
    const s = blend(0.1, ball(0.3, 24).color("#ff0000"), ball(0.3, 24).up(0.4).color("#0000ff"), ...(fade === undefined ? [] : [{ fade }]));
    const red = s.mesh.layers.find((l) => l.id === COLOR)!.data;
    let mixed = 0;
    s.mesh.corners.forEach((v, c) => {
      const [y, r] = [s.points[v]![1], red[c * 4]!];
      if (y < 0.05) assert.ok(r > 0.99, `${r} at ${y}`);
      if (y > 0.35) assert.ok(r < 0.01, `${r} at ${y}`);
      if (r > 0.1 && r < 0.9) mixed++;
    });
    return mixed;
  };
  assert.ok(of() > 100);
  assert.equal(of(0), 0);
});

test("blend stays within the triangles it is given", () => {
  for (const triangles of [400, 2000]) {
    const n = blend(0.1, ball(0.3, 24), ball(0.2, 24).up(0.35), { triangles }).mesh.starts.length - 1;
    assert.ok(n <= triangles && n > triangles * 0.6, `${n}`);
  }
});

test("what blend can't do is refused, with the shape and what to write instead", () => {
  const b = ball(0.3);
  // @ts-expect-error: the radius is missing.
  assert.throws(() => blend(b, b), /radius comes first/);
  assert.throws(() => blend(0.1), /at least one shape/);
  assert.throws(() => blend(-0.1, b), /radius/);
  assert.throws(() => blend(0.1, b, { triangles: 10 }), /whole number from 100/);
  // @ts-expect-error: no such option.
  assert.throws(() => blend(0.1, b, { smooth: 1 }), /no option smooth/);
  // @ts-expect-error: a list of shapes.
  assert.throws(() => blend(0.1, [b, b]), /argument 2 is a list.* join\(a, b\)/);
  assert.throws(() => blend(0.1, b, mesh([[0, 0, 0], [1, 0, 0], [0, 0, 1]], [[0, 1, 2]])), /argument 3, .* has a hole.*thickness/);
  assert.throws(() => blend(0.1, b, box(1, 0.00001, 1).up(1)), /argument 3, .* too thin.* join\(blend/);
  assert.throws(() => blend(0.1, b, ball(0.5).paint(([, y]) => (y > 0 ? "#ff0000" : "#0000ff"), 128)), /picture.*Blend first/);
});

test("a cut or a union beside a rounded edge leaves the flat faces flat to the light", () => {
  const flat = plate([[-0.025, 0.03], [0.025, 0.03], [0.07, 0.17], [0.02, 0.21], [-0.05, 0.16]], 0.012).round(0.005).color("#f0a35b");
  for (const [name, made] of [["union", flat.union(ball(0.045, 20).scale(1, 1, 0.7))], ["cut", flat.cut(box(0.02, 0.02, 0.1).up(0.12))]] as const) {
    const [{ mesh: { co, corners, layers } }] = read(glb("m", partsOf({ blade: made })).bytes).map((p) => p.shape) as [Shape];
    const normals = layers.find((l) => l.id === NORMAL)!.data;
    let seen = 0;
    for (let t = 0; t < corners.length; t += 3) {
      if (![0, 1, 2].every((k) => Math.abs(co[corners[t + k]! * 3 + 2]! - 0.006) < 1e-6)) continue;
      seen++;
      for (let k = 0; k < 3; k++) assert.ok(normals[(t + k) * 3 + 2]! > 0.999, `${name}: a corner of the front leans to ${normals[(t + k) * 3 + 2]}`);
    }
    assert.ok(seen > 2, `${name}: the front has ${seen} triangles`);
  }
});

test("the same material put together in another order is the same material", () => {
  const [a, b] = [box(1, 1, 1).color("#e2674a").rough(0.4), box(1, 1, 1).rough(0.4).color("#e2674a")];
  const of = (s: Shape) => s.mesh.layers.find((l) => l.id === MATERIAL)!.data[0];
  assert.equal(of(a), of(b));
});
