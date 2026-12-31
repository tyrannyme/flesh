import assert from "node:assert/strict";
import test from "node:test";
import { timing } from "../src/ts/index.ts";

test("a shared beat holds still, hits on time, and overshoots only by the amount written", () => {
  const hit = timing([[0, 0], [0.32, -0.2], [0.4, -0.2], [0.5, 1.1], [0.7, 1]]);
  assert.equal(hit(-0.01), 0);
  assert.equal(hit(0.36), -0.2);
  assert.equal(hit(0.5), 1.1);
  assert.equal(hit(1), 1);
  for (let i = 0; i <= 100; i++) assert.ok(hit(i / 100) >= -0.2 && hit(i / 100) <= 1.1);
});

test("a delayed loop meets the previous cycle with the same speed, even with an offset origin", () => {
  const sway = timing([[1, 0], [1.25, 1], [1.75, -1], [2, 0]], { loop: true });
  assert.equal(sway(-0.25), -1);
  assert.equal(sway(4.25), 1);
  const d = 1e-5;
  assert.ok(sway(1 + d) > d);
  assert.ok(Math.abs((sway(1 + d) + sway(1 - d)) / d) < 0.001);
  assert.throws(() => timing([[0, 0], [0, 1]]), /after/);
  assert.throws(() => timing([[0, 0], [1, 1]], { loop: true }), /same value/);
  assert.throws(() => timing([[0, 0], [1, NaN]]), /finite/);
  assert.throws(() => sway(Infinity), /finite/);
});
