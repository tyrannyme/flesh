// Skeletons, weights, morphs and clips, through a file and back. Run with `node --test tests/rig.test.ts`.

import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { glb, type Part } from "../src/ts/glb.ts";
import { load, MORPH, WEIGHT, type Layer } from "../src/ts/kernel.ts";
import { open, read } from "../src/ts/read.ts";
import type { Clip, Skeleton } from "../src/ts/rig.ts";
import { box, Shape } from "../src/ts/shape.ts";

if (process.env["MODELER_WASM"]) load(new Uint8Array(fs.readFileSync(process.env["MODELER_WASM"])));

const half = Math.sqrt(0.5);
const layer = (id: number, width: number, data: number[]): Layer => ({ id, on: 0, width, mixes: true, data: Float64Array.from(data) });
const points = (s: Shape) => Array.from({ length: s.mesh.co.length / 3 }, (_, i) => [...s.mesh.co.subarray(i * 3, i * 3 + 3)]);

/** An arm of two bones, the second one turned, and a box they bend that also has a morph. */
function arm(change: (p: number[]) => number[] = ([, y]) => [y! < 1 ? 1 : 0.25, y! < 1 ? 0 : 0.75]) {
  const bare = box(1, 2, 1).at(0, 1, 0);
  const skin = new Shape({ ...bare.mesh, layers: [...bare.mesh.layers, layer(WEIGHT, 2, points(bare).flatMap(change)), layer(MORPH, 3, points(bare).flatMap(([, y]) => [0, y! > 1 ? 0.5 : 0, 0]))] });
  const parts: Part[] = [
    { name: "upper", place: { at: [0, 0.5, 0] }, parts: [{ name: "lower", place: { at: [0, 0.5, 0], turn: [half, 0, 0, half], scale: [2, 2, 2] }, parts: [{ name: "hat", shape: box(0.1, 0.1, 0.1), place: { at: [0, 0, 0.5] }, parts: [] }] }] },
    { name: "body", shape: skin, skeleton: "arm", morphs: ["tall"], parts: [] },
  ];
  const skeletons: Skeleton[] = [{ name: "arm", bones: ["upper", "lower"] }];
  const clips: Clip[] = [
    { name: "wave", loop: true, tracks: [{ part: "lower", what: "turn", times: [0, 0.5, 1], values: [half, 0, 0, half, 0, 0, 0, 1, half, 0, 0, half] }, { part: "body", what: "morphs", times: [0, 1], values: [0, 1] }] },
    { name: "hop", tracks: [{ part: "upper", what: "at", times: [0, 0.25], values: [0, 0.5, 0, 0, 1, 0], hold: true }] },
  ];
  return { parts, skeletons, clips };
}

test("a rig comes back as it was written, and writes the same file again", () => {
  const made = arm();
  const { bytes } = glb("arm", made.parts, made);
  const back = open(bytes);
  assert.deepEqual(back.skeletons, made.skeletons);
  assert.deepEqual(back.clips.map((c) => [c.name, c.loop, c.tracks.map((t) => [t.part, t.what, t.hold])]), [["wave", true, [["lower", "turn", undefined], ["body", "morphs", undefined]]], ["hop", undefined, [["upper", "at", true]]]]);
  const body = back.parts[1]!;
  assert.deepEqual([body.skeleton, body.morphs, body.place], ["arm", ["tall"], undefined]);
  // The rest pose, points, weights and morphs, whatever order the points come in.
  const rows = (s: Shape) => points(s).map((p, i) => {
    const row = (id: number, n: number) => [...s.mesh.layers.find((l) => l.id === id)!.data.subarray(i * n, i * n + n)];
    return [...p, ...row(WEIGHT, 2), ...row(MORPH, 3)].map((x) => (Math.round(x * 1e5) / 1e5 || 0).toFixed(5)).join(" ");
  }).sort();
  assert.deepEqual(rows(body.shape!), rows(made.parts[1]!.shape!));
  const again = open(glb("arm", back.parts, back).bytes);
  assert.deepEqual(rows(again.parts[1]!.shape!), rows(body.shape!));
  // Standing still, the hat is where its bones put it: 0.5 along a turned Z of twice the size, from 1 up.
  const hat = read(bytes)[0]!.parts[0]!.parts[0]!.shape!.bounds;
  assert.deepEqual([hat.low[1], hat.high[1]].map((y) => Math.round(y * 1e4) / 1e4), [-0.1, 0.1]);
});

test("a rig that can't work says why", () => {
  const { parts, skeletons, clips } = arm();
  const loose = arm(([, y]) => [y! < 1 ? 1 : 0, 0]);
  assert.throws(() => glb("a", loose.parts, loose), /No bone of "arm" moves 4 of the points of "body"/);
  assert.throws(() => glb("a", parts, { skeletons: [{ name: "arm", bones: ["upper", "elbow"] }] }), /"elbow", which is no part/);
  assert.throws(() => glb("a", parts, { skeletons: [{ name: "arm", bones: ["upper"] }] }), /weights for 2 bones, but "arm" has 1/);
  assert.throws(() => glb("a", parts, { skeletons, clips: [{ name: "wave", tracks: [{ part: "hat", what: "at", times: [0, 0], values: [0, 0, 0, 0, 0, 0] }] }] }), /later than the one before/);
  assert.throws(() => glb("a", [...parts, { name: "lower", parts: [] }], { skeletons, clips }), /two parts have that name/);
});
