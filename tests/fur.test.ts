// Fur: sheets of tufts that lie over a skin. Run with `node --test tests/fur.test.ts`.

import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { check } from "../src/ts/check.ts";
import { glb } from "../src/ts/glb.ts";
import { COLOR, load, NORMAL } from "../src/ts/kernel.ts";
import { partsOf } from "../src/ts/script.ts";
import { ball, box, finish, fur, mesh, type Point } from "../src/ts/index.ts";

if (process.env["FLESH_WASM"]) load(new Uint8Array(fs.readFileSync(process.env["FLESH_WASM"])));

const skin = ball(0.2, 32).up(0.25).color("#ead3ad").skin();
const coat = fur(skin, { long: 0.06, color: ["#ead3ad", "#fdf5e4"], flow: [0, 0, -1], triangles: 2400 });
/** How far each point of a shape lies outside the ball. */
const off = (p: Point) => Math.hypot(p[0], p[1] - 0.25, p[2]) - 0.2;

test("tufts cover the skin on all sides, with their roots in it and their tips off it", () => {
  const faces = coat.mesh.starts.length - 1;
  assert.ok(faces * 2 <= 2400 && faces * 2 > 2000, `${faces * 2} triangles`);
  const roots: Point[] = [];
  for (let k = 0; k < coat.points.length; k += 6) {
    roots.push(coat.points[k]!);
    assert.ok(off(coat.points[k]!) < 0.001 && off(coat.points[k + 4]!) > 0.002 && off(coat.points[k + 4]!) < 0.05, `${off(coat.points[k]!)} ${off(coat.points[k + 4]!)}`);
    // Tips lie behind their roots, but for those at the very front and back, which have nowhere to go.
    if (Math.abs(roots.at(-1)![2]) < 0.15) assert.ok(coat.points[k + 4]![2] + coat.points[k + 5]![2] < coat.points[k]![2] + coat.points[k + 1]![2]);
  }
  for (const p of skin.points) assert.ok(roots.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 0.07), `bare at ${p}`);
});

test("both sides of a tuft take the light of the skin, so the outline has no dark rim", () => {
  const { corners, starts, layers } = coat.mesh;
  const light = layers.find((l) => l.id === NORMAL)!.data;
  for (let f = 0; f + 1 < starts.length; f++) {
    const p = coat.points[corners[starts[f]!]!]!;
    const n = [0, 1, 2].map((a) => light[starts[f]! * 3 + a]!);
    assert.ok(n[0]! * p[0] + n[1]! * (p[1] - 0.25) + n[2]! * p[2] > 0.15, `face ${f} is lit from inside`);
  }
  // Each sheet comes twice, front and back in one place, and no game has to turn one around.
  assert.deepEqual(coat.points.slice(0, 6), coat.points.slice(6, 12));
  const text = new TextDecoder().decode(glb("m", partsOf({ skin, coat }, "m")).bytes);
  assert.match(text, /"name":"Fur"[^}]*/);
  assert.doesNotMatch(text.slice(0, text.indexOf('"accessors"') + 1) + text.slice(text.indexOf('"materials"'), text.indexOf('"materials"') + 900), /"doubleSided":true/);
});

test("it grows where it is told, in the colour of each place, and a build has nothing to say about it", () => {
  const half = fur(skin, { long: ([x]) => Math.max(0, x) * 0.3, color: ([, y]) => (y > 0.25 ? "#ff0000" : "#0000ff"), where: ([, , z]) => z < 0.1, triangles: 1600 });
  const tint = half.mesh.layers.find((l) => l.id === COLOR)!.data;
  for (let k = 0; k < half.points.length; k += 12) {
    const p = half.points[k]!;
    assert.ok(p[0] > -0.02 && p[2] < 0.13);
    if (Math.abs(p[1] - 0.25) > 0.04) assert.equal(tint[(k / 12) * 16 * 4]! > 0.5, p[1] > 0.25);
  }
  const notes = check(partsOf({ skin, coat }, "m")).notes;
  assert.deepEqual(notes.filter((n) => !/floats/.test(n)), []);
  const done = finish({ skin, coat }, 0.2, { size: 256 });
  assert.equal(done.coat.mesh.starts.length, coat.mesh.starts.length);
  const again = fur(skin, { long: 0.06, color: ["#ead3ad", "#fdf5e4"], flow: [0, 0, -1], triangles: 2400 });
  assert.deepEqual(again.mesh.co, coat.mesh.co);
});

test("what it can't do, it says", () => {
  assert.throws(() => fur(skin, { length: 1 } as never), /there is no "length"/);
  assert.throws(() => fur(skin, { long: 40 }), /long is 40/);
  assert.throws(() => fur(skin, { lift: 3 }), /lift is 3/);
  assert.throws(() => fur(skin, { where: () => false }), /no place for it/);
});

test("fur says how long a tuft must be and needs a surface", () => {
  assert.throws(() => fur(box(1, 1, 1), { long: 0.005, triangles: 80 }), /long.*above 0.0069/);
  assert.throws(() => fur(mesh([], [])), /fur: .*no faces/);
});
