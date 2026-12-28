import assert from "node:assert/strict";
import test from "node:test";
import { box, material, model, moving } from "../src/ts/index.ts";
import { glb } from "../src/ts/glb.ts";
import { surfaces } from "../src/ts/read.ts";
import { png } from "../src/ts/png.ts";

test("model takes placed parts by name and keeps their pictures through a change", () => {
  const image = { name: "grain", png: png({ width: 1, height: 1, rgb: Uint8Array.of(210, 75, 40) }) };
  const shape = box(1, 2, 3).of(material("oak", "#fff", { image }));
  const child = { name: "board", shape, parts: [], place: { at: [1, 0, 0] as const } };
  const file = glb("door", [{ name: "frame", parts: [child, child], place: { at: [0, 2, 0] } }]).bytes;
  const parts = model(file);
  assert.deepEqual(Object.keys(parts), ["board", "board 2"]);
  assert.deepEqual(parts.board!.origin, [1, 2, 0]);
  assert.deepEqual(parts.board!.middle, [1, 2, 0]);
  const next = glb("door", [{ name: "panel", shape: parts.board!.up(3), parts: [] }]).bytes;
  const { json, bytes } = surfaces(next);
  assert.deepEqual(bytes(json.images[0].bufferView), image.png);
  assert.equal(json.materials[0].name, "oak");
  assert.deepEqual(model(next).panel!.middle, [1, 5, 0]);
  assert.deepEqual(model(file).board!.middle, [1, 2, 0]);
});

test("model takes a moment of a named clip and refuses missing poses and broken files", () => {
  const motion = moving({ lid: box(1, 1, 1) }, { clips: { lift: { ease: false, lid: { 0: {}, 1: { move: [0, 2, 0] } } } } });
  const file = glb("lid", motion.parts, motion).bytes;
  assert.deepEqual(model(file, { clip: "lift", at: 0.5 }).lid!.middle, [0, 1, 0]);
  assert.throws(() => model(file, { clip: "open" }), /no clip "open".*lift/);
  assert.throws(() => model(file, { at: 1 }), /give a clip/);
  assert.throws(() => model(file, { clip: "lift", at: -1 }), /second/);
  assert.throws(() => model(file, { clip: "lift", at: 2 }), /ends at 1/);
  assert.throws(() => model(file.slice(0, 28)), /incomplete/);
  assert.throws(() => model(new Uint8Array()), /GLB/);
});

test("a packed part keeps its hinge even when its middle is elsewhere", () => {
  const shape = box(1, 2, 3).up(1).pivot(0, 2, 0);
  const file = glb("flap", [{ name: "flap", shape, parts: [] }], {}, { packed: true }).bytes;
  const flap = model(file).flap!;
  assert.deepEqual(flap.origin, shape.origin);
  assert.deepEqual(flap.middle, shape.middle);
});
