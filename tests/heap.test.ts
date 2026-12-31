import assert from "node:assert/strict";
import test from "node:test";
import { ball, box, drum, heap, join, lathe, material, mesh, ring, rock, rod } from "../src/ts/index.ts";
import { check } from "../src/ts/check.ts";
import { glb } from "../src/ts/glb.ts";
import { UV } from "../src/ts/kernel.ts";
import { partsOf } from "../src/ts/script.ts";

const chest = box(0.44, 0.14, 0.32).stand().cut(box(0.4, 0.18, 0.28).stand().up(0.02));
const coin = drum(0.045, 0.009, 12).of(material("gold", "#dc963a", { metal: 1 })).uv(([x, , z]) => [x, z]);
const slope = mesh([[-1, 0, -1], [-1, 0, 1], [1, 0.2, 1], [1, 0.2, -1]], [[0, 1, 2, 3]]);

test("a heap of coins leans in a chest, even under its lid", () => {
  const closed = join(chest, box(0.44, 0.02, 0.32).on(chest)).right(2);
  const coins = heap(coin, 40, { in: closed, seed: 3 });
  assert.equal(coins.measure().pieces, 40);
  assert.equal(coins.pieces.length, 40);
  assert.ok(coins.pieces.some((c) => c.size[1] > 0.015));
  assert.equal(coins.materials[0]!.name, "gold");
  for (const c of coins.pieces) {
    for (const [x, y, z] of c.points) {
      assert.ok(Math.abs(x - 2) < 0.200001 && Math.abs(z) < 0.140001);
      assert.ok(y >= 0.019999 && y <= 0.140001);
    }
    assert.deepEqual(c.mesh.layers.find((l) => l.id === UV), coin.mesh.layers.find((l) => l.id === UV));
  }
  assert.deepEqual(check(partsOf({ closed, coins }, "chest")).notes, []);
});

test("a heap mixes shapes, repeats byte for byte and takes a seed", () => {
  const make = (seed: number) => heap([rock(0.06, 1).color("#982"), ball(0.04, 8).color("#588")], 12, { on: slope, seed });
  const first = make(17);
  assert.equal(new Set(first.pieces.map((s) => s.points.length)).size, 2);
  const file = (seed: number) => glb("stones", partsOf({ stones: make(seed) }, "stones")).bytes;
  assert.deepEqual(file(17), file(17));
  assert.notDeepEqual(file(17), file(18));
  assert.deepEqual(check(partsOf({ slope, first }, "stones")).notes, []);
  for (const [x, y] of first.points) assert.ok(y >= (x + 1) * 0.1 - 1e-8);
  assert.equal(first.follow("Root").color("#789").measure().pieces, 12);
});

test("a heap fills a hollow, lays long shapes down and accepts hollow pieces", () => {
  const cup = lathe([[0.18, 0], [0.2, 0.24], [0.18, 0.24], [0.16, 0.02]], 12);
  const apple = heap(ball(0.055, 12), 1, { in: cup });
  assert.ok(Math.abs(apple.bounds.low[1] - 0.02) < 1e-8);
  const logs = heap(rod(0.6, 0.05, 8), 8);
  assert.ok(logs.pieces[0]!.size[1] < 0.101);
  assert.ok(Math.abs(logs.bounds.low[1]) < 1e-8);
  assert.equal(heap(cup, 4).measure().pieces, 4);
  // A ring drops over the post all the way to the foot.
  const post = join(box(1, 0.1, 1).stand(), rod(1, 0.025).stand());
  const washer = heap(ring(0.1, 0.03, 16, 8), 1, { on: post, wide: 0.01 });
  assert.ok(Math.abs(washer.bounds.low[1] - 0.1) < 1e-8);
  assert.equal(heap(coin, 8).cut(box(0.05, 1, 1)).measure().openEdges, 0);
});

test("a heap explains an open piece, an oversized piece and a full container", () => {
  assert.throws(() => heap([coin, slope], 10), /shape 2 is open.*Close/);
  assert.throws(() => heap(ball(1), 1, { in: chest }), /shape 1.*inside.*scale/);
  assert.throws(() => heap(box(0.24, 0.08, 0.24), 20, { in: chest }), /of 20 pieces fit.*Ask for/);
  const snug = box(0.14, 0.16, 0.14).stand().cut(box(0.101, 0.18, 0.101).stand().up(0.02));
  assert.equal(heap(box(0.1, 0.1, 0.1), 1, { in: snug }).measure().pieces, 1);
  const open = join(chest, box(0.44, 0.35, 0.02).stand().up(0.14).back(0.15));
  assert.throws(() => heap(ball(0.155, 12), 1, { in: open }), /inside.*scale/);
  assert.throws(() => heap([], 1), /list/);
  assert.throws(() => heap(coin, 1.2), /whole number/);
  assert.throws(() => heap(coin, 5, { wide: -1 }), /wide/);
});

test("a heap suggestion needs loose things and several real crossings", () => {
  const pieces = [coin, coin.right(0.025).up(0.002), coin.left(0.03).up(0.003)];
  const suggestion = (model: Record<string, typeof coin>) => check(partsOf(model, "model")).ideas.some((s) => s.includes("heap("));
  assert.ok(suggestion({ coins: join(...pieces) }));
  assert.ok(suggestion({ coin1: pieces[0]!, coin2: pieces[1]!, coin3: pieces[2]! }));
  for (const name of ["rivets", "petals", "planks", "teeth"]) assert.ok(!suggestion({ [name]: join(...pieces) }));
  assert.ok(!suggestion({ coins: join(coin, pieces[1]!, coin.left(0.2)) }));
  assert.ok(!suggestion({ coins: heap(coin, 12) }));
});
