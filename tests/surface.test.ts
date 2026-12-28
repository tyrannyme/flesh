import assert from "node:assert/strict";
import test from "node:test";
import { box, material, mesh, type Flat, type Shape } from "../src/ts/index.ts";
import { glb } from "../src/ts/glb.ts";
import { NORMAL, UV } from "../src/ts/kernel.ts";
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

test("ofFaces changes one face and leaves the paint and UVs of its neighbours intact", () => {
  const oak = material("oak", "#851");
  const brass = material("brass", "#fa6", { metal: 1 });
  const post = box(1, 2, 1).of(oak).color("#f00").uv(([x, y]) => [x, y]);
  const capped = post.ofFaces(([x, y], { normal, face, material }) => {
    assert.equal(material.name, "oak");
    assert.ok(face >= 0 && face < 6);
    if (normal[1] > 0.9 && y === 1 && x === 0) return brass;
  });
  assert.deepEqual(post.materials.map((m) => m.name), ["oak"]);
  assert.deepEqual(new Set(capped.materials.map((m) => m.name)), new Set(["oak", "brass"]));
  const { objects, json } = surfaces(glb("post", [{ name: "post", shape: capped, parts: [] }]).bytes);
  const { looks, colors, uvs } = objects[0]!;
  assert.equal(looks.filter((m) => json.materials[m].name === "brass").length, 2);
  for (const [i, m] of looks.entries()) {
    const top = json.materials[m].name === "brass";
    for (let c = 3 * i; c < 3 * i + 3; c++) {
      assert.equal(colors![4 * c + 1], top ? Math.fround(brass.base[1]) : 0);
      if (top) assert.equal(uvs[c * 2 + 1], 1);
    }
  }
  assert.throws(() => post.ofFaces(() => "wood" as never), /face 0 needs a material/);
});

test("weighted lets a large face guide a narrow one only at smooth edges", () => {
  const sheet = mesh([[0, 0, 0], [1, 0, 0], [0, 3, 0], [1, 0, 1]], [[0, 1, 2], [1, 0, 3]]).pivot(0, 1, 0);
  const normal = (s: Shape) => Array.from(s.mesh.layers.find((l) => l.id === NORMAL)!.data.slice(0, 3));
  assert.deepEqual(normal(sheet.weighted()), [0, 0, 1]);
  const smooth = sheet.smooth();
  const byArea = smooth.weighted();
  const [, y, z] = normal(byArea);
  assert.ok(Math.abs(z! / y! - 3) < 1e-9);
  const [, v, w] = normal(smooth.weighted("area and angle"));
  assert.ok(Math.abs(w! / v! - 6) < 1e-9);
  assert.deepEqual(byArea.origin, sheet.origin);
  assert.deepEqual(byArea.points, sheet.points);
  assert.ok(!smooth.mesh.layers.some((l) => l.id === NORMAL));
  assert.throws(() => sheet.weighted("weight" as never), /weighted.*area and angle/);
});
