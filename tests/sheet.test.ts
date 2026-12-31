import assert from "node:assert/strict";
import test from "node:test";
import { box, paint, sheet } from "../src/ts/index.ts";
import { glb } from "../src/ts/glb.ts";
import { png, unpng } from "../src/ts/png.ts";
import { read } from "../src/ts/read.ts";
import { partsOf } from "../src/ts/script.ts";
import { radio } from "./radio.ts";

const body = box(1.5, 1.25, 0.75).up(0.875);
const foot = box(0.25, 0.25, 0.75).up(0.125);
const model = { body, feet: { left: foot.left(0.625), right: foot.right(0.625) } };

for (const clear of [false, true]) test(`sheet measures separate feet on ${clear ? "transparent" : "plain"} ground`, () => {
  const s = sheet(radio(clear), 1.5);
  for (const view of [s.front, s.back]) {
    assert.deepEqual(view.spans(0), [[-0.75, -0.5], [0.5, 0.75]]);
    assert.deepEqual(view.spans(1.5), [[-0.75, 0.75]]);
    assert.deepEqual(view.spans(-0.01), []);
    assert.deepEqual(view.spans(1.51), []);
    assert.equal(view.color(0, 0.1), undefined);
    assert.equal(view.color(0.76, 1), undefined);
    assert.equal(view.color(0.75, 0), "#27202d");
  }
  assert.deepEqual(s.side.spans(0.25), [[-0.375, 0.375]]);
  assert.equal(s.front.color(0, 1.2), "#ffdd96");
  assert.equal(s.back.color(0.5, 1.2), "#ffdd96");
  assert.equal(s.back.color(-0.5, 1.2), "#493253");
  assert.deepEqual(s.fit(model), { front: 1, side: 1, back: 1 });
});

test("sheet compares the whole silhouette, including missing feet and material beyond the frame", () => {
  const s = sheet(radio(), 1.5);
  assert.deepEqual(s.fit(body), { front: 480 / 512, side: 60 / 72, back: 480 / 512 });
  assert.deepEqual(s.fit(box(3, 1.5, 0.75).up(0.75)), { front: 512 / 1152, side: 1, back: 512 / 1152 });
  assert.deepEqual(s.fit(body.right(4)), { front: 0, side: 60 / 72, back: 0 });
});

test("sheet projects from both sides, with the back and the right profile turned into model coordinates", () => {
  const s = sheet(radio(), 1.5);
  assert.equal(s.project([0, 1.2, 0], { normal: [0, 0, 1] }), "#ffdd96");
  assert.equal(s.project([0, 1.2, 0], { normal: [0, 0, -1] }), "#493253");
  assert.equal(s.project([0, 0.1, 0], { normal: [0, 0, 1] }), undefined);
  for (const x of [-1, 1]) assert.equal(s.project([0, 1, 0.3], { normal: [x, 0, 0] }), "#dc553d");
  const small = sheet(radio(), 0.3);
  assert.equal(small.front.color(0, 0.175 - 0.125), "#dc553d");
  const other = sheet(radio(), 1.5, { cuts: [30, 47], side: "left" });
  assert.equal(other.side.color(0.3, 1), "#1f8a91");
  assert.equal(other.side.color(-0.3, 1), "#dc553d");
  const make = () => glb("radio", partsOf(paint(model, s.project, { size: 128, hard: true }), "radio")).bytes;
  const file = make();
  assert.deepEqual(file, make());
  const texture = read(file)[0]!.shape!.materials[0]!.image!;
  const { rgba } = unpng(texture.png);
  const colors = new Set<number>();
  for (let i = 0; i < rgba.length; i += 4) colors.add((rgba[i]! << 16) | (rgba[i + 1]! << 8) | rgba[i + 2]!);
  for (const color of [0xffdd96, 0xdc553d, 0x1f8a91, 0x493253, 0x27202d]) assert.ok(colors.has(color), color.toString(16));
});

test("sheet refuses an empty panel, bad cuts or a missing scale", () => {
  const blank = png({ width: 9, height: 2, rgb: new Uint8Array(54) });
  assert.throws(() => sheet(blank, 1), /clear gaps/);
  assert.throws(() => sheet(blank, 1, { cuts: [8, 6] }), /increasing/);
  assert.throws(() => sheet(blank, NaN), /metres/);
  assert.throws(() => sheet(blank, 0), /metres/);
  assert.throws(() => sheet(blank, 1, { tolerance: 256 }), /tolerance/);
});
