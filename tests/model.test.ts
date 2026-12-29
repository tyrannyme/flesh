import assert from "node:assert/strict";
import test from "node:test";
import { box, material, model, moving, socket } from "../src/ts/index.ts";
import { glb } from "../src/ts/glb.ts";
import { read, surfaces } from "../src/ts/read.ts";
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

test("a picture on an edited part keeps its GLB wrap modes without changing other pictures", () => {
  const pngBytes = png({ width: 1, height: 1, rgb: Uint8Array.of(210, 75, 40) });
  const image = { name: "atlas", png: pngBytes, wrap: [33071, 33648] as const };
  const board = box(1, 2, 3).of(material("oak", "#fff", { image })).uv(([x, y]) => [x, y]);
  const make = (shape: typeof board) => glb("door", [{ name: "panel", shape, parts: [] }]).bytes;
  const { json } = surfaces(make(model(make(board)).panel!.up(1)));
  assert.deepEqual(json.samplers[json.textures[0].sampler], { magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33648 });
  const plain = surfaces(make(board.of(material("tile", "#fff", { image: { name: "tile", png: pngBytes } }))));
  assert.equal(plain.json.samplers.length, 2);
  assert.equal(plain.json.textures[0].sampler, 0);
});

test("moving keeps a finished rig, its sockets and its samplers down to the last byte", () => {
  const source = moving({ group: { coat: box(1, 2, 1).stand().follow(([, y]) => ({ hip: 1 - y / 2, chest: y / 2 }))
    .morph("breathe", ([x, y, z]) => [x, y, z * 1.2]), clasp: socket([0, 1, 0], [1, 0, 0]).follow("chest") } }, {
    bones: { hip: { from: [0, 0, 0], to: [0, 1, 0] }, chest: { on: "hip", to: [0, 2, 0] } },
    layers: { body: "hip" }, clips: {
      walk: { loop: true, speed: 2, layer: "body", extras: { steps: [0.2, 0.7] }, seconds: 1, hip: [{}, { turn: [0, 25, 0] }] },
      sigh: { coat: { 0: {}, 1: { breathe: 1 } } },
    },
  });
  for (const packed of [true, false]) {
    const file = glb("coat", source.parts, source, { packed }).bytes;
    const next = moving(model(file));
    assert.deepEqual(glb("coat", next.parts, next).bytes, file);
    for (const clip of next.clips) for (let k = 0; k < 30; k++) {
      const at = next.long(clip.name) * k / 29;
      assert.deepEqual(next.at(clip.name, at)[0]!.parts[0]!.shape!.mesh.co, read(file, { clip: next.clips.indexOf(clip), at })[0]!.parts[0]!.shape!.mesh.co);
    }
    assert.equal(surfaces(glb("coat", next.parts, next, { unsigned: true }).bytes).json.asset.generator, undefined);
  }
});
