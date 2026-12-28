import assert from "node:assert/strict";
import test from "node:test";
import { box, material, mesh, plate, Shape } from "../src/ts/index.ts";
import { glb } from "../src/ts/glb.ts";
import { surfaces } from "../src/ts/read.ts";
import { SHARP } from "../src/ts/kernel.ts";

test("triangulate splits a concave cap and keeps the colour, UV, material and hinge of each side", () => {
  const top = material("lid", "#fea");
  const block = plate([[0, 0], [3, 0], [3, 3], [2, 3], [2, 1], [1, 1], [1, 3], [0, 3]], 0.1)
    .flat().color("#235").ofFaces((_, { normal }) => normal[2] > 0.9 ? top : undefined)
    .uv(([x, y]) => [x, y]).pivot(3, 1, 0);
  const split = block.triangulate();
  assert.deepEqual(split.origin, block.origin);
  assert.deepEqual(split.points, block.points);
  assert.equal(split.mesh.starts.length, 29);
  assert.ok(split.mesh.starts.every((v, k) => v === k * 3));
  const file = (shape: Shape) => glb("panel", [{ name: "panel", shape, parts: [] }]).bytes;
  const drawn = (s: Shape) => {
    const { co, corners, colors, uvs, looks } = surfaces(file(s)).objects[0]!;
    return { points: corners.map((i) => co.slice(3 * i, 3 * i + 3)), colors, uvs, looks };
  };
  assert.deepEqual(drawn(block), drawn(split));
  assert.deepEqual(file(split), file(split.triangulate()));
  const seen: string[] = [];
  split.ofFaces((_, { material }) => { seen.push(material.name); });
  assert.equal(seen.filter((name) => name === "lid").length, 6);
  assert.equal(seen.length, 28);
});

test("a diagonal does not take a sharp mark from the edge it starts on", () => {
  const { mesh } = box(1, 1, 1);
  const data = new Float64Array(mesh.corners.length).fill(1);
  const shape = new Shape({ ...mesh, layers: [{ id: SHARP, on: 2, width: 1, mixes: false, data }] });
  const marks = shape.triangulate().mesh.layers[0]!.data;
  assert.equal(marks.length, 36);
  assert.equal(marks.reduce((a, b) => a + b), 24);
});

test("measure counts the original faces and the triangles of a closed shape separately", () => {
  const block = box(1, 2, 3).at(10, 5, 3);
  const one = { vertices: 8, faces: 6, triangles: 12, pieces: 1, openEdges: 0, area: 22, volume: 6 };
  assert.deepEqual(block.measure(), one);
  assert.deepEqual(block.triangulate().measure(), { ...one, faces: 12 });
  assert.deepEqual(block.mirror().measure(), { vertices: 16, faces: 12, triangles: 24, pieces: 2, openEdges: 0, area: 44, volume: 12 });
});

test("a bent sheet measures both triangles and has no volume", () => {
  const sheet = mesh([[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 1]], [[0, 1, 2, 3]]);
  assert.deepEqual(sheet.measure(), { vertices: 4, faces: 1, triangles: 2, pieces: 1, openEdges: 4, area: 0.5 + Math.sqrt(3) / 2 });
  const inward = mesh([[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], [[0, 1, 2], [0, 2, 3], [0, 3, 1], [1, 3, 2]]);
  assert.equal(inward.measure().volume, -1 / 6);
});
