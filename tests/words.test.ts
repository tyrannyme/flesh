import assert from "node:assert/strict";
import test from "node:test";
import { ball, box, curve, drum, tube } from "../src/ts/index.ts";
import { glb } from "../src/ts/glb.ts";

test("a curve goes through its points, and a smooth tube keeps its thickness", () => {
  const points = [[0, 0, 0], [1, 1, 0], [2, 0, 0]] as const;
  const c = curve(points, 4);
  assert.equal(c.length, 9);
  for (const k of [0, 1, 2]) assert.deepEqual([...c[k * 4]!], [...points[k]!]);
  assert.equal(curve(points, 4, { closed: true }).length, 12);
  assert.ok(tube([[0, 0, 0], [0, 1, 0], [0, 2, 0]], 0.1, 32, { smooth: true }).size[0] > 0.199);
});

test("onto takes what faces the front to a place on the surface", () => {
  const head = ball(1, 64).up(2);
  const spot = drum(0.1, 0.02, 12).tilt(90).onto(head, [0.5, 2]);
  assert.ok(Math.abs(spot.middle[0] - 0.5) < 0.01 && spot.middle[2] > 0.8);
  assert.ok(Math.abs(Math.hypot(...head.near([0, 9, 0], 0.5)) - 3.5) < 0.001);
  assert.equal(head.near([[0, 2], [0.1, 2.1]]).length, 2);
  assert.throws(() => spot.at(9, 0, 0).onto(head, [0, 2]), /away from the origin/);
  assert.throws(() => head.near([3, 2]), /nothing of that shape is at 3, 2. It goes from -0.999 to 0.999 across and 1.000 to 3.000 up/);
});

test("a shape turns about a point", () => {
  const arm = box(0.1, 1, 0.1).at(0, -0.5, 0).at(1, 2, 0).turn("z", 90, [1, 2, 0]);
  assert.ok(Math.abs(arm.middle[0] - 1.5) < 1e-9 && Math.abs(arm.middle[1] - 2) < 1e-9);
});

test("a function that takes only the place paints what one that also takes here paints, and here is there however it is asked for", () => {
  const shape = ball(0.5, 12).color("#3377aa");
  const drawn = (f: Parameters<typeof shape.paint>[0]) => {
    const { bytes } = glb("one", [{ name: "one", shape: shape.paint(f, 128), parts: [] }]);
    return Buffer.from(bytes).toString("base64");
  };
  const by = (x: number) => (Math.sin(x * 20) > 0 ? "#ffcc00" : undefined);
  assert.equal(drawn(([x]) => by(x)), drawn(([x], _here) => by(x)));
  const open = drawn((_p, here) => [here.edge, here.open, here.normal[1]]);
  assert.equal(drawn((...all) => [all[1].edge, all[1].open, all[1].normal[1]]), open);
  assert.equal(drawn(function () { return [arguments[1].edge, arguments[1].open, arguments[1].normal[1]]; }), open);
  assert.equal(drawn((_p, here = undefined as never) => [here.edge, here.open, here.normal[1]]), open);
});
