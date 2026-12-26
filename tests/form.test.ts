// Forms made anew: remesh, relax and simplify. Run with `node --test tests/form.test.ts`.

import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { ball, box, join, material, mesh, rock } from "../src/ts/index.ts";
import { carried, materials, type Shape } from "../src/ts/shape.ts";
import { load, COLOR, MATERIAL } from "../src/ts/kernel.ts";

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
