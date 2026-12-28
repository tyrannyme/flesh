import assert from "node:assert/strict";
import test from "node:test";
import { box, material, type Flat } from "../src/ts/index.ts";
import { glb } from "../src/ts/glb.ts";
import { UV } from "../src/ts/kernel.ts";
import { png } from "../src/ts/png.ts";
import { surfaces } from "../src/ts/read.ts";

test("uv places each side of a seam separately and tiles outside the picture in packed files too", () => {
  const image = { name: "stripe", png: png({ width: 2, height: 1, rgb: Uint8Array.of(0, 0, 0, 255, 255, 255) }) };
  const base = box(1, 2, 3).of(material("cloth", "#fff", { image })).up(1);
  const shape = base.uv(([x, y, z], { normal: [a, b], material, middle, face, corner }) => {
    assert.equal(material.name, "cloth");
    assert.ok(face >= 0 && face < 6 && corner >= 0 && corner < 4);
    assert.equal(middle[1], 1 + b);
    return [a ? z : x, b ? z : y];
  });
  assert.equal(base.mesh.layers.find((l) => l.id === UV), undefined);
  const more = shape.uv((_, { uv }) => [uv![0] * 2, uv![1] * 2]);
  assert.deepEqual(more.origin, base.origin);
  assert.equal(more.mesh.co.length, 24);
  for (const packed of [false, true]) {
    const { bytes } = glb("roll", [{ name: "roll", shape: more, parts: [] }], {}, { packed });
    const { objects } = surfaces(bytes);
    const uv = objects[0]!.uvs;
    assert.deepEqual([...new Set(uv)].sort((a, b) => a - b), [-3, -1, 0, 1, 3, 4]);
    assert.equal(uv.length, 72);
  }
});

test("a bad UV names the corner to fix", () => {
  for (const bad of [null, 4, new Array(2), [0], [1, 2, 3], [0, NaN], [1e60, 0], [0, "2"]])
    assert.throws(() => box(1, 1, 1).uv(() => bad as unknown as Flat), /uv: face 0, corner 0.*\[u, v\]/);
});
