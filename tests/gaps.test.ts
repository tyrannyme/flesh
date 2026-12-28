import assert from "node:assert/strict";
import test from "node:test";
import { gaps, standApart } from "../src/ts/gaps.ts";

test("the nearest gap agrees with every pair, including a point on the limit", () => {
  const parts = Array.from({ length: 123 }, (_, i) => {
    const low = [i % 9, (i * 7) % 13, (i * 5) % 11];
    return { low, high: low.map((x, a) => x + ((i + a) % 4)) };
  });
  const near = gaps(parts, 0);
  for (const [i, a] of parts.entries()) {
    const distances = parts.map((b, j) => i === j ? Infinity : Math.hypot(...a.low.map((x, k) => Math.max(0, x - b.high[k]!, b.low[k]! - a.high[k]!))));
    assert.equal(near(i), Math.min(...distances));
  }
  const row = parts.map((_, i) => ({ low: [0, 0, 2 * i], high: [1, 1, 2 * i + 1] }));
  assert.ok(standApart(row, 0.999));
  assert.ok(!standApart(row, 1));
  assert.ok(!standApart([row[0]!, row[0]!], 0));
});
