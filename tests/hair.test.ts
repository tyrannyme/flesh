import assert from "node:assert/strict";
import { test } from "node:test";
import { ball, blend, hair, human, join, lock, mesh, moving, person, tube, type Hair, type Point, type Shape } from "../src/ts/index.ts";
import { check } from "../src/ts/check.ts";
import { Solids } from "../src/ts/inside.ts";

const both = (s: Shape) => join(s, s.flip());
// A head 0.23 m high with ears and a neck, on shoulders.
const head = blend(0.018, ball(1, 32).scale(0.074, 0.086, 0.096).at(0, 0.144, -0.012), ball(1, 24).scale(0.062, 0.078, 0.062).at(0, 0.088, 0.024),
  tube([[0, 0.08, -0.03], [0, -0.09, -0.03]], 0.05, 20), [both(ball(1, 14).scale(0.01, 0.031, 0.018).at(0.0765, 0.096, -0.012)), 0.005], { triangles: 3000 }).up(1.47).color("#e6b597");
const body = tube([[0, 1, 0], [0, 1.26, 0], [0, 1.36, -0.015], [0, 1.41, -0.03], [0, 1.45, -0.03]], [[0.13, 0.09], [0.17, 0.11], [0.17, 0.09], [0.09, 0.06], [0.055, 0.055]], 28, { smooth: 4 }).color("#6f7f8c");

/** The points of each piece, the cap first. */
function pieces(s: Shape): Point[][] {
  const { starts, corners, co } = s.mesh;
  const own = Int32Array.from({ length: co.length / 3 }, (_, v) => v);
  const root = (v: number): number => (own[v] === v ? v : (own[v] = root(own[v]!)));
  for (let f = 0; f + 1 < starts.length; f++) for (let c = starts[f]! + 1; c < starts[f + 1]!; c++) own[root(corners[c]!)] = root(corners[starts[f]!]!);
  const all = new Map<number, Point[]>();
  s.points.forEach((p, v) => all.set(root(v), [...(all.get(root(v)) ?? []), p]));
  return [...all.values()];
}

const STYLES: [string, Hair][] = [
  ["long with bangs", { bangs: true }], ["long, parted on the left", { parting: "left" }], ["curtain", { parting: "middle", bangs: "curtain" }],
  ["bob", { style: "bob", bangs: "side" }], ["short", { style: "short" }], ["ponytail", { style: "ponytail" }],
];
for (const [name, options] of STYLES)
  test(`${name}: closed locks that lie on the head and cover it`, () => {
    const made = hair(head, { over: body, ...options });
    const { parts, notes } = check([{ name: "hair", shape: made, parts: [] }, { name: "head", shape: head, parts: [] }, { name: "body", shape: body, parts: [] }]);
    assert.ok(parts[0]!.closed);
    assert.ok(parts[0]!.triangles >= 3000 && parts[0]!.triangles <= 12000, `${parts[0]!.triangles}`);
    assert.deepEqual(notes.filter((n) => !n.startsWith("The model floats")), []);

    // Only roots go into the head.
    const skull = new Solids([head.mesh]);
    for (const p of pieces(made).slice(1)) for (const at of p.slice(Math.floor(p.length * 0.3))) assert.ok(skull.beside(at, 0.05).far > -0.003, `${at.map((x) => x.toFixed(3))} is inside the head`);

    // From above, both sides and behind, hair lies over the skull wherever that is.
    const cover = new Solids([made.mesh]);
    const middle: Point = [0, 1.61, -0.012];
    for (let around = 0; around < 360; around += 12)
      for (let down = 0; down <= 84; down += 7) {
        const [a, d] = [(around * Math.PI) / 180, (down * Math.PI) / 180];
        if (Math.cos(a) > 0 && down > 42) continue;
        const way: Point = [Math.sin(d) * Math.sin(a), Math.cos(d), Math.sin(d) * Math.cos(a)];
        assert.ok((cover.way(middle, way) ?? 0) > skull.way(middle, way)! + 0.002, `scalp shows at ${around}° around, ${down}° down`);
      }
  });

test("the same script gives the same bytes, and another seed others", () => {
  const [a, b, c] = [hair(head, { bangs: true }), hair(head, { bangs: true }), hair(head, { bangs: true, seed: 2 })];
  const bytes = (s: Shape) => Buffer.concat([s.mesh.co, s.mesh.starts, s.mesh.corners, ...s.mesh.layers.map((l) => l.data)].map((x) => Buffer.from(x.buffer, x.byteOffset, x.byteLength)));
  assert.ok(bytes(a).equals(bytes(b)));
  assert.ok(!bytes(a).equals(bytes(c)));
});

test("it grows on a ball, keeps to a number of triangles, and is as long as asked", () => {
  const made = hair(ball(0.12, 24).up(1), { bangs: true, triangles: 3500, length: 0.5 });
  const { starts, corners } = made.mesh;
  assert.ok(corners.length - 2 * (starts.length - 1) <= 3500);
  const longer = hair(ball(0.12, 24).up(1), { bangs: true, triangles: 3500, length: 0.7 });
  assert.ok(Math.abs(made.bounds.low[1] - longer.bounds.low[1] - 0.2) < 0.04);
});

test("long hair sways with bones of its own, and the crown stays with the head", () => {
  const made = hair(head, { bangs: true, over: body, triangles: 4000 });
  const bones = { ...person(1.7), Hair1: { on: "Head", from: [0, 1.5, -0.11], to: [0, 1.36, -0.13] }, Hair2: { on: "Hair1", to: [0, 1.2, -0.13] } } as const;
  const hangs = made.follow(([, y, z]) => {
    const [low, end] = [z < 0 ? Math.min(Math.max((1.5 - y) / 0.12, 0), 1) : 0, Math.min(Math.max((1.38 - y) / 0.12, 0), 1)];
    return { Head: 1 - low, Hair1: low * (1 - end), Hair2: low * end };
  });
  const model = moving({ hair: hangs, head: head.follow("Head"), body: body.follow("Chest") }, { bones, clips: { sway: { Hair1: { 0: {}, 0.5: { turn: [0, 0, 8] }, 1: {} } } } });
  const now = model.at("sway", 0.5).find((p) => p.name === "hair")!.shape!.points;
  const gone = made.points.map((p, v) => Math.hypot(...p.map((x, a) => x - now[v]![a]!)));
  made.points.forEach((p, v) => p[1] > 1.51 && assert.ok(gone[v]! < 1e-6));
  assert.ok(Math.max(...gone) > 0.02);
});

test("a lock is one closed solid with a pointed end", () => {
  const made = lock([[0, 1, 0], [0.02, 0.9, 0.03], [0, 0.8, 0]], { wide: 0.03, thick: 0.008, up: [0, 0, 1] });
  const [part] = check([{ name: "lock", shape: made, parts: [] }]).parts;
  assert.ok(part!.closed && part!.pieces === 1);
  assert.ok(made.size[0] > 0.028 && made.size[0] < 0.06);
  assert.equal(made.points.filter((p) => p[1] < 0.8 + 1e-6).length, 1);
  assert.ok(lock([[0, 1.72, 0.06], [0.03, 1.66, 0.1]], { up: head }).points.length > 0);
});

test("no lock is inside out, however wild they are", () => {
  const made = hair(human({ tall: 1.7, sex: "woman", age: 22, from: { africa: 0.4, europe: 0.3, asia: 0.3 }, ideal: 0.9, weight: 0.34, face: { eyeSize: 1, eyeOpen: 0.7, headRound: 0.4, chinPointed: 0.4, noseWidth: -0.4, noseUp: 0.3, lowerLip: 0.3 }, build: { handSize: 0.3, footSize: 0.3, neckLength: 0.2 }, mood: { smile: 0.25 } }).skin, { style: "short", shine: "#7d5fb0", bangs: "side", parting: "none", volume: 0.05, locks: 16, loose: 10, ragged: 0.8 });
  assert.deepEqual(check([{ name: "hairs", shape: made, parts: [] }]).notes.filter((n) => /inside out/.test(n)), []);
});

test("what it can't do it says, with what to write instead", () => {
  const no = (options: object, says: RegExp) => assert.throws(() => hair(head, options as Hair), says);
  no({ fringe: true }, /there is no "fringe".*bangs/);
  no({ style: "mohawk" }, /"long", "bob", "short", "ponytail"/);
  no({ length: 0.05 }, /length is 0.05.*style: "short"/);
  no({ parting: "top" }, /parting is "top"/);
  no({ bangs: "wavy" }, /bangs is "wavy"/);
  no({ locks: 3 }, /from 8 to 80/);
  no({ brow: 0.1 }, /brow is 0.1/);
  no({ over: "body" }, /over takes the shapes/);
  no({ triangles: 200 }, /fewer than \d+ triangles.*locks/);
  assert.throws(() => hair("head" as never), /say what it grows on/);
  assert.throws(() => lock([[0, 0, 0]]), /two or more points/);
  assert.throws(() => lock([[0, 0, 0], [0, 1, 0]], { wide: 0 }), /wide is 0/);
});

test("long locks fall over the shoulders of a head away from the origin", () => {
  const skull = ball(0.12, 16);
  const centre = hair(skull);
  const beside = hair(skull.right(1)).left(1);
  for (const end of ["low", "high"] as const)
    assert.ok(Math.abs(centre.bounds[end][0] - beside.bounds[end][0]) < 0.005);
});

test("hair needs a surface and a lock needs a direction across its path", () => {
  assert.throws(() => hair(mesh([], [])), /hair: .*no faces/);
  assert.throws(() => lock([[0, 0, 0], [0, 0, 1]], { up: [0, 0, 1] }), /lock: .*up.*across/);
});
