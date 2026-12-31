import assert from "node:assert/strict";
import test from "node:test";
import { VOXLoader } from "three/addons/loaders/VOXLoader.js";
import { voxFile } from "../src/ts/vox.ts";
import { join, Shape, voxels } from "../src/ts/index.ts";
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
  assert.throws(() => voxels([257, 256, 256], () => {}), /too many cells/);
  for (const w of [0, 4097, 1.5, NaN]) assert.throws(() => voxels([w, 1, 1], () => {}), /whole/);
  assert.throws(() => voxels([1, 1, 1], (g) => g.box([1, 0, 0], [1, 1, 1], "#abb")), /fit/);
  assert.throws(() => voxels([1, 1, 1], (g) => g.layer(0, ["a"], {})), /"a"/);
  assert.throws(() => voxels([2, 1, 2], (g) => g.layer(0, ["a", "a."], { a: "#fff" })), /equal rows/);
});

test("a VOX scene keeps interior cells, placements, names and a common palette", () => {
  const body = voxels([3, 3, 3], (g) => {
    g.box([0, 0, 0], [3, 3, 3], "#ab2354");
    g.box([1, 1, 1], [1, 1, 1], "#345");
    g.box([2, 0, 0], [1, 1, 1], null);
  }).stand();
  const lid = voxels([3, 2, 3], (g) => g.layer(0, ["..a"], { a: "#345" })).up(4 / 16);
  const notes: string[] = [];
  const file = voxFile([{ name: "body", shape: body }, { name: "lid", shape: lid }], notes);
  assert.deepEqual(notes, []);
  assert.ok(file);
  assert.equal(new DataView(file.buffer).getUint32(16, true), file.length - 20);
  const { chunks, scene } = new VOXLoader().parse(file.slice().buffer);
  assert.equal(chunks.length, 2);
  const [a, b] = chunks;
  assert.equal(a!.data.length, 26 * 4);
  assert.deepEqual([...a!.data.slice(12 * 4, 13 * 4)], [1, 1, 1, 2]);
  assert.deepEqual(a!.palette.slice(1, 3), [0xff5423ab, 0xff554433]);
  assert.deepEqual(b!.size, { x: 3, y: 3, z: 2 });
  assert.deepEqual([...b!.data], [2, 2, 0, 2]);
  assert.deepEqual(b!.palette, a!.palette);
  assert.equal(scene.getObjectByName("body")!.position.y, 1);
  assert.equal(scene.getObjectByName("lid")!.position.y, 4);
});

test("joined grids turn and reflect without changing the source recipe", () => {
  const grid = voxels([256, 2, 4], (g) => g.box([255, 1, 0], [1, 1, 1], "#cfe"));
  const shape = join(grid, grid.scale(-1, 1, 1).right(16)).spin(90);
  const file = voxFile([{ name: "arms", shape }], [])!;
  const { chunks, scene } = new VOXLoader().parse(file.slice().buffer);
  assert.deepEqual(chunks[0]!.size, { x: 4, y: 256, z: 2 });
  assert.deepEqual([...chunks[0]!.data], [0, 255, 1, 1]);
  assert.deepEqual([...chunks[1]!.data], [0, 0, 1, 1]);
  assert.equal(scene.getObjectByName("arms.2")!.position.z, -256);
  for (const other of [grid.spin(45), grid.up(0.01), grid.scale(2)]) {
    const notes: string[] = [];
    assert.equal(voxFile([{ name: "a", shape: grid }, { name: "b", shape: other }], notes), undefined);
    assert.match(notes[0]!, /No VOX/);
  }
});

test("only the colours left in the grid consume VOX palette entries", () => {
  const shape = voxels([255, 1, 1], (g) => {
    g.box([0, 0, 0], [255, 1, 1], "#fff");
    for (let i = 0; i < 255; i++) g.box([i, 0, 0], [1, 1, 1], "#" + i.toString(16).padStart(6, "0"));
  });
  const file = voxFile([{ name: "row", shape }], [])!;
  const { chunks } = new VOXLoader().parse(file.slice().buffer);
  assert.equal(chunks[0]!.data.at(-1), 255);
  assert.equal(chunks[0]!.palette[255], 0xfffe0000);
});
