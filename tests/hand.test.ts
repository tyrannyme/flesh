import assert from "node:assert/strict";
import { test } from "node:test";
import { ball, blend, hand, handOf, join, moving, person, tube, type Grip, type Hand, type Point, type Shape } from "../src/ts/index.ts";
import { check } from "../src/ts/check.ts";

const POSES: Grip[] = ["open", "relaxed", "fist", "point", { hold: 0.01 }, { hold: 0.05 }, { hold: 0.2 }, { hold: 0.4 }];
const near = (a: Point, b: Point, off = 1e-6) => a.forEach((x, k) => assert.ok(Math.abs(x - b[k]!) <= off, `${a} is not ${b}`));
const looks = (h: Hand | undefined, side: string, palm: Point, fingers: Point, thumb: Point) => {
  assert.equal(h?.side, side);
  near(h!.palm, palm), near(h!.fingers, fingers), near(h!.thumb, thumb);
};

test("a hand is one closed skin of few triangles, as long as it says, in every pose", () => {
  for (const fingers of [3, 4] as const)
    for (const pose of POSES) {
      const h = hand(1, { pose, fingers });
      const { corners, starts } = h.mesh;
      const edges = new Set<string>();
      for (let f = 0; f + 1 < starts.length; f++) for (let c = starts[f]!; c < starts[f + 1]!; c++) edges.add(`${corners[c]},${corners[c + 1 === starts[f + 1] ? starts[f]! : c + 1]}`);
      assert.equal(edges.size, corners.length);
      for (const e of edges) assert.ok(edges.has(e.split(",").reverse().join()), "a side with nothing beyond it");
      assert.ok((starts.length - 1) * 2 <= (fingers === 3 ? 576 : 720));
      if (pose === "open") assert.ok(Math.abs(h.bounds.high[0] - 1) < 0.005, `${h.bounds.high[0]}`);
    }
});

test("fingers bend only toward the palm", () => {
  for (const pose of POSES) {
    // Beyond the knuckles nothing rises above the back of the hand, and what is bent hangs below it.
    const out = hand(1, { pose }).points.filter((p) => p[0] > 0.5);
    assert.ok(out.every((p) => p[1] < 0.14), JSON.stringify(pose));
    if (pose !== "open") assert.ok(out.some((p) => p[1] < -0.15), JSON.stringify(pose));
  }
});

test("a hand knows its side, palm, fingers and thumb, whatever is done to it", () => {
  const left = hand(0.1);
  looks(handOf(left)[0], "left", [0, -1, 0], [1, 0, 0], [0, 0, 1]);
  looks(handOf(left.flip())[0], "right", [0, -1, 0], [-1, 0, 0], [0, 0, 1]);
  looks(handOf(hand(0.1, { side: "right" }))[0], "right", [0, -1, 0], [-1, 0, 0], [0, 0, 1]);
  looks(handOf(left.flip("y"))[0], "right", [0, 1, 0], [1, 0, 0], [0, 0, 1]);
  looks(handOf(left.turn("z", 90).at(1, 2, 3).scale(2))[0], "left", [1, 0, 0], [0, 1, 0], [0, 0, 1]);
  const moved = handOf(left.turn("z", 90).at(1, 2, 3).scale(2))[0]!;
  near(moved.wrist, [2, 4, 6]);
  assert.ok(Math.abs(moved.size - 0.2) < 1e-9);
  assert.deepEqual(handOf(ball(1)), []);
});

test("joined, blended and simplified, each hand still knows itself", () => {
  const bones = person(1.2);
  const pair = join(hand(bones, "LeftHand"), hand(bones, "RightHand", { pose: "fist" }), ball(0.1));
  const w = bones.LeftHand.from!;
  for (const shape of [pair, pair.simplify(500), pair.relax()]) {
    const [a, b, ...more] = handOf(shape);
    assert.equal(more.length, 0);
    assert.deepEqual([a!.side, b!.side], ["left", "right"]);
    near(a!.wrist, w, 0.002), near(b!.wrist, [-w[0], w[1], w[2]], 0.002);
  }
  const arm = tube([[0.2, w[1], 0], w], 0.02, 12);
  const [one, ...rest] = handOf(blend(0.01, arm, hand(bones, "LeftHand")));
  assert.equal(rest.length, 0);
  looks({ ...one!, palm: one!.palm.map(Math.round) as unknown as Point, fingers: one!.fingers.map(Math.round) as unknown as Point, thumb: one!.thumb.map(Math.round) as unknown as Point }, "left", [0, -1, 0], [1, 0, 0], [0, 0, 1]);
});

test("a hand closes around what it holds: it touches it and sinks in by next to nothing", () => {
  for (const r of [0.04, 0.08, 0.15, 0.3, 0.4]) {
    const h = hand(1, { pose: { hold: r } });
    const { at, axis, radius } = handOf(h)[0]!.hold!;
    near(axis, [0, 0, 1]);
    assert.ok(Math.abs(radius - r) < 1e-9);
    const gaps = h.points.map((p) => Math.sqrt((p[0] - at[0]) ** 2 + (p[1] - at[1]) ** 2) - r).sort((a, b) => a - b);
    assert.ok(gaps[0]! > -0.04 && gaps[20]! < 0.03, `${r}: ${gaps[0]} ${gaps[20]}`);
  }
  assert.equal(handOf(hand(1))[0]!.hold, undefined);
});

test("on a bone a hand is of the right side and the right way round, and a wrong one is refused", () => {
  const bones = person(1.2);
  const made = (h: Shape, more = {}) => moving({ h, body: ball(0.2).up(0.8).follow("Chest") }, { bones: { ...bones, ...more } });
  made(hand(bones, "LeftHand")), made(hand(bones, "RightHand", { pose: { hold: 0.01 } }));
  const w = bones.RightHand.from!;
  const size = 0.1;
  assert.throws(() => made(hand(size).turn("y", 180).at(...w).follow("RightHand")), /h is a left hand, and RightHand is on the right.*hand\(bones, "RightHand"\).*side: "right"/s);
  assert.throws(() => made(hand(size, { side: "right" }).turn("x", 180).at(...w).follow("RightHand")), /palm turned 180°/);
  assert.throws(() => made(hand(size, { side: "right" }).turn("z", 60).at(...w).follow("RightHand")), /fingers 60° away/);
  moving({ h: hand(size).turn("y", 180).at(...w).follow("RightHand"), body: ball(0.2).up(0.8).follow("Chest") }, { bones, unnatural: { RightHand: "sewn on by a mad doctor" } });
  // A bone without a palm takes that of its hand.
  const { palm: _, ...bare } = bones.LeftHand;
  assert.ok(!made(hand(bones, "LeftHand"), { LeftHand: bare }).notes.some((n) => n.includes("LeftHand")));
});

test("what a hand can't do is said, with what to write", () => {
  const bones = person(1.2);
  assert.throws(() => hand(0), /size is 0/);
  assert.throws(() => hand(0.1, { pose: { hold: 0.1 } }), /can't close around.*up to 0.04 m/);
  assert.throws(() => hand(0.1, { pose: "wave" as never }), /"open", "relaxed", "fist", "point" or \{ hold/);
  assert.throws(() => hand(bones, "LeftPaw"), /no bone "LeftPaw"/);
  assert.throws(() => hand(bones, "LeftHand", { side: "right" }), /on backwards/);
  assert.throws(() => hand(0.1, { finger: 4 } as never), /no "finger"/);
});

test("two hands made of balls get a word, and those of hand(), a paw and a lone glove don't", () => {
  const said = (parts: Record<string, Shape>) => check(Object.entries(parts).map(([name, shape]) => ({ name, shape, parts: [] }))).ideas.filter((s) => s.includes("hands of your own"));
  const mitt = ball(0.05);
  assert.match(said({ body: ball(0.3), gloveL: mitt.right(0.3), gloveR: mitt.left(0.3) }).join(), /gloveL and gloveR are hands of your own making/);
  assert.equal(said({ body: ball(0.3), "glove-1": mitt.right(0.3), glove1: mitt.left(0.3) }).length, 1);
  assert.deepEqual(said({ body: ball(0.3), handL: hand(0.1), handR: hand(0.1).flip() }), []);
  assert.deepEqual(said({ body: ball(0.3), pawL: mitt.right(0.3), pawR: mitt.left(0.3), handle1: mitt, handle2: mitt }), []);
  assert.deepEqual(said({ glove: mitt }), []);
});
