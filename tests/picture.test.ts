import assert from "node:assert/strict";
import test from "node:test";
import { MATERIAL, UV } from "../src/ts/kernel.ts";
import { picture, type Camera } from "../src/ts/picture.ts";
import { png } from "../src/ts/png.ts";
import { box, join, material, Shape, store } from "../src/ts/shape.ts";

const SIZE = 64;
const front: Camera = { at: [0, 0, 10], to: [0, 0, 0], wide: 0.4 };
/** The colour of one pixel of what a camera sees: red, green and blue. */
const seen = (shape: Shape, camera: Camera, x = 32, y = 32, sides = true) => {
  const { rgb } = picture([{ name: "it", shape, parts: [] }], { size: SIZE, cameras: [camera], bare: true, sides, ground: "#000000" });
  return Array.from(rgb.subarray((y * SIZE + x) * 3, (y * SIZE + x) * 3 + 3));
};
const nothing = (c: number[]) => c.every((x) => x === 0);

test("a camera sees what is before it, as large as it is wide, and nothing behind it", () => {
  const red = box(2, 2, 2).of(material("red", "#ff0000"));
  // Four metres show in 64 pixels at the middle of the box, so its front is a little over half of them.
  assert.ok(!nothing(seen(red, front)) && !nothing(seen(red, front, 17, 32)));
  assert.ok(nothing(seen(red, front, 12, 32)));
  // Away from it, and with a wall running past the camera on both sides.
  assert.ok(nothing(seen(red, { ...front, to: [0, 0, 20] })));
  const long = box(1, 1, 40).at(0, -1.5, 0).of(material("red", "#ff0000"));
  assert.ok(!nothing(seen(long, { at: [0, 0, 0], to: [0, 0, -1], wide: 2 }, 32, 50)));
  assert.ok(nothing(seen(long, { at: [0, 0, 0], to: [0, 0, -1], wide: 2 }, 32, 10)));
});

test("a camera looks where it is pointed, not at the middle of the model", () => {
  const red = box(2, 2, 2).of(material("red", "#ff0000"));
  const past: Camera = { at: [2, 0, 10], to: [2, 0, 0], wide: 0.4 };
  assert.ok(nothing(seen(red, past)));
  assert.ok(!nothing(seen(red, past, 10, 32)));
  // From above and from below, the front is at the bottom of the picture.
  const nose = box(1, 1, 1).at(0, 0, 1).of(material("red", "#ff0000"));
  for (const y of [10, -10]) {
    const camera: Camera = { at: [0, y, 0], to: [0, 0, 0], wide: 0.4 };
    assert.ok(!nothing(seen(nose, camera, 32, 48)));
    assert.ok(nothing(seen(nose, camera, 32, 16)));
  }
});

/** One square across the front, a metre each way, with its picture the right way up. */
const sheet = (of: number) =>
  new Shape({
    co: Float64Array.of(-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0),
    starts: Int32Array.of(0, 4),
    corners: Int32Array.of(0, 1, 2, 3),
    layers: [{ id: MATERIAL, on: 1, width: 1, mixes: false, data: Float64Array.of(of) }, { id: UV, on: 2, width: 2, mixes: true, data: Float64Array.of(0, 0, 1, 0, 1, 1, 0, 1) }],
  });

test("the back of a face shows only where its material has two sides, or nobody asked for the difference", () => {
  const behind: Camera = { ...front, at: [0, 0, -10] };
  const one = sheet(store(material("red", "#ff0000")));
  assert.ok(!nothing(seen(one, front)));
  assert.ok(nothing(seen(one, behind)));
  assert.ok(!nothing(seen(one, behind, 32, 32, false)));
  assert.ok(!nothing(seen(sheet(store(material("red", "#ff0000", { double: true }))), behind)));
});

test("clear pixels cut a face out, and what is behind it shows", () => {
  // The left half is solid, the right half clear.
  const image = { name: "half", hard: true, png: png({ width: 2, height: 1, rgb: Uint8Array.of(255, 255, 255, 255, 255, 255, 255, 0) }) };
  const card = sheet(store(material("card", "#ffffff", { image, cut: true })));
  assert.ok(!nothing(seen(card, front, 24)));
  assert.ok(nothing(seen(card, front, 40)));
  const [r, g] = seen(join(card, box(2, 2, 0.1).at(0, 0, -1).of(material("red", "#ff0000"))), front, 40) as [number, number];
  assert.ok(r > 100 && g < 60, `${r}, ${g} is red`);
});

test("without a floor, the front, the back and the sides of a thing are about as bright, and what faces down is dark", () => {
  const cube = box(1, 1, 1).of(material("grey", "#808080", { rough: 1 }));
  const from = (x: number, y: number, z: number) => seen(cube, { at: [x, y, z], to: [0, 0, 0], wide: 0.4 })[1]!;
  const sides = [from(0, 0, 10), from(0, 0, -10), from(10, 0, 0), from(-10, 0, 0)];
  assert.ok(Math.max(...sides) - Math.min(...sides) < 20, `${sides}`);
  assert.ok(from(0, 10, 0) > Math.max(...sides) && from(0, -10, 0) < Math.min(...sides) - 30);
});
