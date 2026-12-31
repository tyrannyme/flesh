import assert from "node:assert/strict";
import test from "node:test";
import { Shape, voxels } from "../src/ts/index.ts";
import { COLOR } from "../src/ts/kernel.ts";
import { linear } from "../src/ts/shape.ts";

test("a grid shares its outside and has no faces between colours", () => {
  const pair = voxels([2, 1, 1], (g) => {
    g.box([0, 0, 0], [2, 1, 1], "#fff");
    g.layer(0, [".r"], { r: "#c23" });
  });
  assert.ok(pair instanceof Shape);
  assert.deepEqual(pair.voxelSize, [2, 1, 1]);
  assert.deepEqual(pair.size, [2 / 16, 1 / 16, 1 / 16]);
  assert.deepEqual(pair.middle, [0, 0, 0]);
  assert.equal(pair.count, 2);
  assert.equal(pair.colors, 2);
  assert.deepEqual(pair.measure(), { vertices: 12, faces: 10, triangles: 20, pieces: 1, openEdges: 0, area: 10 / 256, volume: 2 / 4096 });
  const color = pair.mesh.layers.find((l) => l.id === COLOR)!;
  assert.equal(color.on, 2);
  for (let f = 0; f < 10; f++) {
    const left = pair.mesh.corners.slice(4 * f, 4 * f + 4).some((v) => pair.mesh.co[3 * v]! < 0);
    for (let c = 4 * f; c < 4 * f + 4; c++) assert.deepEqual([...color.data.slice(4 * c, 4 * c + 4)], linear(left ? "#fff" : "#c23"));
  }
});

test("an ellipsoid tests cell centres, later strokes erase or replace, and hidden cells count", () => {
  const make = () => voxels([3, 3, 3], (g) => {
    g.ellipsoid([0, 0, 0], [3, 3, 3], "#234");
    g.box([1, 1, 1], [1, 1, 1], "#fff");
    g.layer(0, [".x.", ".-."], { x: "#223344", "-": null });
  }, { unit: 0.5 });
  const ball = make();
  assert.equal(ball.count, 18);
  assert.equal(ball.colors, 2);
  assert.equal(ball.measure().openEdges, 0);
  assert.equal(ball.measure().volume, 18 / 8);
  assert.deepEqual(make().mesh, ball.mesh);
  const solid = voxels([3, 3, 3], (g) => {
    g.box([0, 0, 0], [3, 3, 3], "#fff");
    g.box([1, 1, 1], [1, 1, 1], "#333");
  });
  assert.equal(solid.colors, 2);
  assert.equal(solid.count, 27);
  assert.equal(solid.measure().faces, 54);
});

test("layers run back to front and mirrors fill only empty cells", () => {
  const mark = voxels([4, 3, 4], (g) => g.layer(0, [".x"], { x: "#aaa" }), { unit: 1 });
  assert.deepEqual(mark.middle, [-0.5, -1, -1.5]);
  const corners = voxels([4, 3, 4], (g) => {
    g.layer(0, ["a..b"], { a: "#f00", b: "#00f" });
    g.mirror("x");
    g.mirror("y");
    g.mirror("z");
  });
  assert.equal(corners.count, 8);
  assert.equal(corners.colors, 2);
  assert.equal(corners.measure().pieces, 8);
  assert.equal(corners.measure().openEdges, 0);
});

test("the grid refuses empty shapes, bad dimensions and marks with no colour", () => {
  assert.throws(() => voxels([1, 1, 1], () => {}), /empty/);
  assert.throws(() => voxels([1, 1, 1], () => {}, { unit: 0 }), /positive/);
  for (const w of [0, 257, 1.5, NaN]) assert.throws(() => voxels([w, 1, 1], () => {}), /whole/);
  assert.throws(() => voxels([1, 1, 1], (g) => g.box([1, 0, 0], [1, 1, 1], "#abb")), /fit/);
  assert.throws(() => voxels([1, 1, 1], (g) => g.layer(0, ["a"], {})), /"a"/);
  assert.throws(() => voxels([2, 1, 2], (g) => g.layer(0, ["a", "a."], { a: "#fff" })), /equal rows/);
});
