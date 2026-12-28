// What a script can ask for that has no good answer, or lies far away, is tiny, or repeats itself.
import assert from "node:assert/strict";
import test from "node:test";
import { ball, box, drum, join, lathe, loft, material, mesh, plate, ring, tube, type Flat, type Point } from "../src/ts/index.ts";
import { glb } from "../src/ts/glb.ts";
import { call, COLOR, op } from "../src/ts/kernel.ts";
import type { Shape } from "../src/ts/shape.ts";

const unit = box(1, 1, 1);
const square: Flat[] = [[0, 0], [1, 0], [1, 1], [0, 1]];
const flat = (z: number): Point[] => square.map(([x, y]) => [x, y, z]);
const measured = (s: Shape) => call(op.measure, [], [], [s.mesh]);
const volume = (s: Shape) => measured(s).f[6]!;
const near = (a: number, b: number, off = 1e-6) => assert.ok(Math.abs(a - b) < off, `${a} is not ${b}`);
const file = (shape: Shape) => {
  const { bytes } = glb("x", [{ name: "x", shape, parts: [] }]);
  return JSON.parse(new TextDecoder().decode(bytes.slice(20, 20 + new DataView(bytes.buffer).getUint32(12, true))));
};

test("a union far from the origin is the one at the origin", () => {
  for (const d of [0, 1e4, 1e6, 1e8]) near(volume(unit.right(d).union(unit.right(d + 0.5)).left(d)), 1.5);
  const tiny = box(0.001, 0.001, 0.001);
  near(volume(tiny.up(1e4).cut(tiny.scale(0.5, 2, 0.5).up(1e4)).down(1e4)) * 1e9, 0.75, 1e-3);
});

test("no file holds a place or a finish that is no number", () => {
  assert.throws(() => file(box(1e40, 1, 1)), /"x" has a point at .*within 1,000,000 m/);
  assert.throws(() => mesh([[NaN, 0, 0], [1, 0, 0], [0, 1, 0]], [[0, 1, 2]]), /mesh: x of point 0 is NaN/);
  assert.throws(() => tube([[0, 0, 0], [0, NaN, 0]], 1), /tube: y of point 2 is NaN/);
  assert.throws(() => tube([[0, 0, 0], [0, 1, 0], [0, 1, 0], [0, 2, 0]], [0.1, 0.09, 0.05, 0.04], 8, { smooth: true }), /points 2 and 3 are in nearly the same place with different radii/);
  assert.throws(() => unit.metal(NaN), /metal: rough is NaN/);
  assert.throws(() => unit.rough(2), /rough: amount is 2. It must be from 0 to 1/);
  assert.throws(() => unit.glass(-1), /glass: clear is -1/);
  assert.throws(() => material("a", "#fff", { metal: 3 }), /material: metal is 3/);
});

test("a ring needs a hole, a count has an end, and a face uses points that are there", () => {
  assert.throws(() => ring(1, 3), /leaves no hole.*less than 2, or use drum\(2\.5, 3\)/);
  assert.throws(() => drum(1, 1, 2 ** 32 + 1), /sides is 4294967297. More than 4096/);
  assert.throws(() => mesh(flat(0), [[0, 0.5, 2]]), /uses point 0\.5/);
  assert.equal(drum(1, 1, 11.6).points.length, 24);
});

test("an outline may go either way round, lie anywhere and come back to its start", () => {
  const path: Point[] = [[0, 0, 0], [0, 0, 1]];
  for (const outline of [square, [...square].reverse(), [...square, square[0]!]]) {
    near(volume(plate(outline, 1)), 1);
    near(volume(tube(path, 1, 4, { outline })), 1);
    assert.equal(plate(outline, 1).points.length, 8);
  }
  near(volume(plate(square.map(([x, y]): Flat => [x + 1e8, y + 1e8]), 1).at(-1e8, -1e8, 0)), 1);
  assert.throws(() => plate([[0, 0], [1, 1], [2, 2]], 1), /plate: the outline has no area: its points lie on one line/);
  assert.throws(() => plate([[0, 0], [1, 1], [0, 0]], 1), /two points/);
  assert.throws(() => plate([[0, 0], [1, 1], [1, 0], [0, 1], [0, 0]], 1), /point 1 to 2 and the one from 3 to 4/);
});

test("a point where a side ends leaves no triangle without area in the file", () => {
  for (const [shape, triangles] of [[unit.taper(0), 6], [ball(1, 8), 48]] as const) {
    const { accessors, meshes } = file(shape);
    assert.equal(accessors[meshes[0].primitives[0].indices].count / 3, triangles);
  }
});

test("what has a hole is not cut with", () => {
  const sleeve = loft([flat(0), flat(1)], { open: true });
  const block = box(2, 2, 2).at(0.5, 0.5, 0.5);
  assert.throws(() => block.cut(sleeve), /cut: argument 1 has a hole, so it has no inside/);
  assert.throws(() => sleeve.union(block), /union: this shape has a hole/);
});

test("every corner of a closed tube is as wide", () => {
  const frame = tube(flat(0), 0.1, 4, { closed: true, up: [0, 0, 1] });
  // Seen from the middle, all four are the same.
  const inner = frame.points.map(([x, y]) => Math.max(Math.abs(x - 0.5), Math.abs(y - 0.5))).sort((a, b) => a - b);
  near(inner[0]!, inner[3]!);
});

test("a small part is as round beside a far one", () => {
  const tiny = box(0.001, 0.001, 0.001);
  assert.equal(join(tiny, tiny.right(10)).round(0.0001).points.length, 2 * tiny.round(0.0001).points.length);
});

test("flat shows the facets of a round edge", () => {
  const way = (s: Shape) => call(op.export, [0, 0, 0, 0], [0], [s.mesh]).i[0]!;
  const round = unit.round(0.1);
  assert.ok(way(round.flat()) > way(round));
});

test("the colours of a loft hold where a ring is one point", () => {
  const cone = loft([Array.from({ length: 4 }, (): Point => [0.5, 0.5, 1]), flat(0), flat(-1)], { colors: ["#f00", "#0f0", "#00f"] });
  const { data } = cone.mesh.layers.find((l) => l.id === COLOR)!;
  cone.mesh.corners.forEach((v, c) => assert.deepEqual([...data.slice(c * 4, c * 4 + 3)], v === 0 ? [1, 0, 0] : v < 5 ? [0, 1, 0] : [0, 0, 1]));
});

test("an outline that ends where it began is turned into a ring, without lids inside", () => {
  const outline: Flat[] = [[1, 0], [2, 0], [2, 1], [1, 1], [1, 0]];
  const tyre = lathe(outline, 64);
  assert.equal(tyre.mesh.starts.length - 1, 4 * 64);
  near(volume(tyre), 3 * 32 * Math.sin((2 * Math.PI) / 64));
  const { data } = lathe(outline, 4, ["#f00", "#0f0", "#00f", "#fff"]).mesh.layers.find((l) => l.id === COLOR)!;
  assert.deepEqual([0, 4, 8, 12].map((face) => [...data.slice(face * 16, face * 16 + 3)]), [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 1]]);
});

test("a file says how far its places reach, and no further", () => {
  assert.deepEqual(file(mesh([...flat(0), [100, 100, 100]], [[0, 1, 2]])).accessors[0].max, [1, 1, 0]);
});

test("a fade of three colours shows the one in the middle", () => {
  const colors = (s: Shape) => {
    const { data } = s.mesh.layers.find((l) => l.id === COLOR)!;
    return new Map(Array.from(s.mesh.corners, (v, c) => [s.points[v]![1].toFixed(2), data[c * 4]!]));
  };
  const l: Flat[] = [[0, 0], [2, 0], [2, 1], [1, 1], [1, 3], [0, 3]];
  for (const s of [unit, drum(1, 1, 8), unit.round(0.1), plate(l, 1), unit.wood()]) {
    const faded = s.color("#000", "#f00", "#000");
    const { low, high } = s.bounds;
    near(volume(faded), volume(s));
    assert.equal(measured(faded).i[0], 0);
    assert.equal(colors(faded).get(((low[1] + high[1]) / 2).toFixed(2)), 1);
    assert.equal(faded.mesh.layers.length, s.color("#000").mesh.layers.length);
  }
  // One that has points enough stays as it is.
  assert.equal(ball(1, 16).color("#000", "#f00", "#000").points.length, ball(1, 16).points.length);
});

test("what is round in few sides is shaded round, and its sides are no edges to round off", () => {
  const ways = (s: Shape) => call(op.export, [0, 0, 0, 0], [0], [s.mesh]).i[0]!;
  // Each point of a rim once for the side and once for the end.
  assert.equal(ways(drum(1, 1, 8)), 32);
  assert.equal(ways(tube([[0, 0, 0], [0, 0, 1]], 1, 9)), 36);
  // The six sides of a nut stand apart.
  assert.equal(ways(drum(1, 1, 6)), 36);
  assert.equal(drum(1, 1, 8).round(0.1, 1).points.length, 32);
});
