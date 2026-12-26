import assert from "node:assert/strict";
import test from "node:test";
import { both, differs } from "../src/ts/beside.ts";
import { ball, box } from "../src/ts/index.ts";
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
