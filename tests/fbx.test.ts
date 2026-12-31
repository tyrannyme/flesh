import assert from "node:assert/strict";
import test from "node:test";
import { readFbx, writeFbx } from "flesh/fbx";
import { glb } from "../src/ts/glb.ts";
import { model, moving, socket, tube } from "../src/ts/index.ts";
import { open, opened } from "../src/ts/read.ts";

test("a finished skin, its socket, a looping turn and a morph come back through FBX", () => {
  const arm = tube([[0, 0, 0], [0, 0.45, 0], [0, 0.5, 0], [0, 0.55, 0], [0, 1, 0]], 0.08);
  const source = moving({ arm: arm.morph("wide", arm.scale(2, 1, 1)), socket_tip: socket([0, 1, 0]).follow("end") }, {
    bones: { base: { from: [0, 0, 0], to: [0, 0.5, 0] }, end: { on: "base", to: [0, 1, 0] } },
    clips: {
      wave: { loop: true, end: { 0: {}, 0.5: { turn: [0, 0, 90] }, 1: {} } },
      grow: { arm: { 0: {}, 1: { wide: 1 } } },
    },
  });
  const before = glb("arm", source.parts, source).bytes;
  const fbx = writeFbx(before);
  assert.deepEqual(writeFbx(before), fbx);
  const back = readFbx(fbx.bytes);
  assert.deepEqual(readFbx(fbx.bytes), back);
  assert.deepEqual([...fbx.leftOut, ...back.leftOut, ...back.missingTextures], []);
  assert.deepEqual(back.clips, ["wave", "grow"]);
  const { clips, skeletons } = open(back.bytes);
  assert.deepEqual(skeletons[0]!.bones, ["base", "end"]);
  assert.ok(clips[0]!.loop);
  for (const clip of back.clips) for (const at of [0, 0.25, 0.5, 0.75, 1]) {
    const a = model(before, { clip, at }).arm!.bounds;
    const b = model(back.bytes, { clip, at }).arm!.bounds;
    for (const key of ["low", "high"] as const) for (const [i, x] of a[key].entries())
      assert.ok(Math.abs(x - b[key][i]!) < 0.0001, `${clip} at ${at} s, ${key}[${i}]`);
  }
  const { json, stands } = opened(back.bytes, { clip: 0, at: 0.5 });
  const tip = stands[json.nodes.findIndex((n: { name: string }) => n.name === "socket_tip")]!;
  assert.ok(Math.abs(tip[3]! + 0.5) < 0.0001 && Math.abs(tip[7]! - 0.5) < 0.0001);
});
