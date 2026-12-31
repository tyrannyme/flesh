import assert from "node:assert/strict";
import test from "node:test";
import { ball, box, expression, finish, join, model, moving, type Shape } from "../src/ts/index.ts";
import { glb } from "../src/ts/glb.ts";
import { picture } from "../src/ts/picture.ts";
import { png } from "../src/ts/png.ts";
import { morphs, read } from "../src/ts/read.ts";
import { partsOf } from "../src/ts/script.ts";

// One red dot with a clear rim. The two eyes should keep the same PNG, even over painted skin.
const image = { name: "dot", png: png({ width: 8, height: 8, rgb: Uint8Array.from({ length: 8 * 8 * 4 }, (_, i) => {
  const p = Math.floor(i / 4);
  return i % 4 === 0 || (i % 4 === 3 && Math.hypot(p % 8 - 3.5, Math.floor(p / 8) - 3.5) < 3) ? 255 : 0;
}) }) };

test("a clip closes both eyes and opens a mouth on a painted head read from a file", () => {
  const skin = ball(1, 40).paint(([, y]) => y > 0 ? "#fbc670" : "#fae4a4", 128);
  const head = model(glb("toy", partsOf({ head: skin }, "toy")).bytes).head!;
  const eye = expression(head, "blink", { image, at: [0.32, 0.12], size: [0.28, 0.36], shut: 0.1 });
  const mouth = expression(head, "mouth", { image: ball(1).color("#271924"), at: [0, -0.25], size: [0.36, 0.3], opens: true, bend: 0.05 });
  const m = moving({ head, eyes: eye.mirror(), mouth }, { clips: {
    blink: { mood: { 0: {}, 0.2: { blink: 1 }, 0.4: {} } },
    talk: { mood: { 0: {}, 0.2: { mouth: 1 }, 0.4: { blink: 1, mouth: 1 } } },
  } });
  const file = () => glb("toy", m.parts, m).bytes;
  const bytes = file();
  assert.deepEqual(file(), bytes);
  assert.deepEqual(morphs(bytes).map((m) => m.name), ["blink", "mouth"]);
  const at = (clip: string, t: number) => model(bytes, { clip, at: t });
  const rest = at("blink", 0), half = at("blink", 0.1), closed = at("blink", 0.2), back = at("blink", 0.4);
  const talk = at("talk", 0.2), both = at("talk", 0.4);
  const high = (s: Shape, h: number) => assert.ok(Math.abs(s.size[1] - h) < 1e-4, `${s.size[1]} instead of ${h}`);
  high(rest.eyes!, 0.36);
  high(half.eyes!, 0.198);
  high(closed.eyes!, 0.036);
  high(back.eyes!, 0.36);
  high(talk.eyes!, 0.36);
  high(both.eyes!, 0.036);
  high(both.mouth!, 0.3);
  high(closed.mouth!, 0.086);
  assert.equal(rest.eyes!.materials.length, 1);
  assert.ok(rest.eyes!.materials[0]!.cut);
  assert.deepEqual(rest.eyes!.materials[0]!.image!.png, image.png);
  assert.deepEqual(rest.head!.mesh.co, both.head!.mesh.co);
  // Count the red pixels in the file as a game would see them, including the head in front of anything buried.
  const red = (at: number) => {
    const { rgb } = picture(read(bytes, { clip: 0, at }), { from: [[0, 0, 1]], size: 256, bare: true });
    let count = 0;
    for (let i = 0; i < rgb.length; i += 3) if (rgb[i]! > 2 * rgb[i + 1]! && rgb[i]! > 2 * rgb[i + 2]!) count++;
    return count;
  };
  const [a, b, c] = [red(0), red(0.1), red(0.2)];
  assert.ok(a > 400 && b > a * 0.4 && b < a * 0.7 && c > 0 && c < a * 0.2, `${a}, ${b}, ${c} red pixels`);
});

test("the patch keeps its picture and morph through finish and moves with its head", () => {
  const head = box(1, 1, 1);
  const eye = expression(head, "wink", { image, at: [0.1, 0], size: [0.2, 0.3], out: 0.004 });
  const face = finish(join(head, eye), { size: 128 });
  assert.ok(face.materials.some((m) => m.image === image));
  const m = moving({ face }, { clips: { nod: { face: { 0: {}, 1: { wink: 1, move: [0, 1, 0] } } } } });
  const points = m.at("nod", 1)[0]!.shape!.points.filter((p) => p[2] > 0.5);
  assert.ok(points.length && points.every(([, y, z]) => Math.abs(y - 1) <= 0.01801 && Math.abs(z - 0.504) < 1e-6));
});

test("an expression needs a whole place on the head and a line with height", () => {
  const head = ball(1);
  const opts = { image, at: [0, 0], size: [0.4, 0.3] } as const;
  assert.throws(() => expression(head, "blink", { ...opts, at: [0.9, 0] }), /blink.*misses the head.*inward/);
  assert.throws(() => expression(head, "mouth", { ...opts, bend: 1 }), /mouth.*misses the head/);
  assert.throws(() => expression(head, "mouth", { ...opts, shut: 0 }), /mouth.*shut/);
  assert.throws(() => expression(head, "mouth", { ...opts, size: [0.2, NaN] }), /mouth.*size/);
  assert.throws(() => expression(head, "mouth", { ...opts, out: -1 }), /mouth.*out/);
  assert.throws(() => expression(head, "blink", { ...opts, image: { name: "eye", png: new Uint8Array() } }), /blink.*PNG/);
  assert.throws(() => expression(head, "turn", opts), /another name/);
});
