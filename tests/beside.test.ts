import assert from "node:assert/strict";
import test from "node:test";
import { both, differs } from "../src/ts/beside.ts";
import { glb } from "../src/ts/glb.ts";
import { ball, box, moving, plate } from "../src/ts/index.ts";
import { read } from "../src/ts/read.ts";
import { partsOf } from "../src/ts/script.ts";

test("two models are set side by side and measured", () => {
  const body = box(1, 1, 1).up(0.5);
  const old = partsOf({ body, knob: ball(0.05).at(0, 1.4, 0) }, "old");
  const same = differs(old, old, "old.glb");
  assert.match(same[0]!, /100% × 100% × 100%/);
  assert.match(same[1]!, /within 0 m$/);
  const less = differs(partsOf({ body }, "new"), old, "old.glb");
  assert.match(less[0]!, /100% × 69% × 100%/);
  assert.match(less[1]!, /up to 0\.4\d* m away/);
  assert.match(less.at(-1)!, /don't: knob$/);
  const { width, height, rgb } = both(old, old, [[0, 0, 1]]);
  assert.equal(rgb.length, width * height * 3);
  assert.equal(height, width * 2);
});

test("a notch in a flat face is no difference, and neither is a bone that a clip turns", () => {
  const u = plate([[0, 0], [3, 0], [3, 3], [2, 3], [2, 1], [1, 1], [1, 3], [0, 3]], 0.1);
  const parts = partsOf(u, "u");
  const same = differs(parts, read(glb("u", parts).bytes), "u.glb");
  assert.match(same[1]!, /within 0 m$/);
  assert.match(same[2]!, /within 0 m$/);
  const lid = moving({ lid: box(1, 0.2, 1).up(0.1).follow("hinge") }, { bones: { hinge: { from: [0, 0, 0], to: [0, 0.1, 0] } }, clips: { turn: { hinge: { 0: {}, 1: { turn: [0, 5, 0] } } } } });
  const old = read(glb("lid", lid.parts, lid).bytes);
  assert.equal(differs(lid.still, old, "lid.glb", lid.joints).length, 3);
  assert.match(differs(lid.still, old, "lid.glb").at(-1)!, /don't: hinge/);
});
