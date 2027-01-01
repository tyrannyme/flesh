import assert from "node:assert/strict";
import test from "node:test";
import { check, strays } from "../src/ts/check.ts";
import { facts } from "../src/ts/facts.ts";
import { glb } from "../src/ts/glb.ts";
import { ball, box, eye, join, material, mesh, moving, socket } from "../src/ts/index.ts";
import { partsOf } from "../src/ts/script.ts";
import { png } from "../src/ts/png.ts";
import { read } from "../src/ts/read.ts";

const notes = (model: object) => check(partsOf(model, "model")).notes;
const base = box(1, 1, 1).stand();

test("socket names start with a letter after socket_ and put the side last", () => {
  const spot = socket([0, 1, 0]);
  for (const name of ["socket", "Socket_lamp", "socket_1", "socket_L_steam", "socket_Steam", "socket_a__b", "socket_a_F", "socket_a_"])
    assert.match(notes({ base, mount: { [name]: spot } }).join(), /mount\.socket.*socket_steam_L/i, name);
  for (const name of ["socket_lamp", "socket_light_1", "socket_steam_L", "socket_nozzle2_BR", "socket_grip_1_FL", "socket_curve_in", "sockets", "grip"])
    assert.deepEqual(notes({ base, [name]: spot.follow("base") }), [], name);
});

test("a socket name belongs to the whole kit, including empty groups and carried places", () => {
  const model = {
    left: { post: base.left(2), socket_hook: socket([-2, 1, 0]).follow("left.post") },
    right: { post: base.right(2), socket_hook: socket([2, 1, 0]) },
  };
  assert.match(notes(model).join(), /right.socket_hook.*left.post.socket_hook.*socket_hook_1/);
  assert.match(notes({ base, socket_hook: {}, other: { socket_hook: socket([0, 1, 0]) } }).join(), /other.socket_hook repeats/);
  assert.match(notes({ socket_hook: base }).join(), /empty place.*holder/);
});

test("a card needs both sides and a picture with holes, and a cutout must not blend like glass", () => {
  const board = base.paint(() => "#fff", 64);
  const card = (alpha: number[], double = true, glass = 0, name = "Flesh cards: fern") => {
    const rgb = Uint8Array.from(alpha.flatMap((a) => [255, 255, 255, a]));
    const image = { name: "fern", png: png({ width: alpha.length, height: 1, rgb }) };
    return material(name, "#fff", { image, cut: !glass, double, glass });
  };
  const said = (...args: Parameters<typeof card>) => notes({ frond: board.of(card(...args)) }).filter((s) => s.includes("frond"));
  assert.match(said([0, 255], false).join(), /fern.*frond.*double: true/);
  assert.match(said([0, 127]).join(), /fern.*frond.*invisible.*opaque/);
  assert.match(said([128, 255]).join(), /fern.*frond.*no holes.*clear/);
  assert.match(said([0, 255], true, 0.05).join(), /fern.*frond.*glass.*cut: true/);
  assert.match(notes({ frond: base.of(card([0, 255])) }).join(), /frond.*no UVs.*fern/);
  assert.ok(!said([0, 255]).some((s) => /invisible|no holes|glass|vanishes|no UVs/.test(s)));
  assert.deepEqual(said([0, 255], false, 0.6, "pane"), []);
  assert.deepEqual(said([255], false, 0, "patch").filter((s) => /no holes|vanishes/.test(s)), []);
});

test("old and new card names survive a round trip and group separated sheets together", () => {
  const sheet = mesh([[0, 0, 0], [1, 0, 0], [0, 1, 0]], [[0, 1, 2]]).uv(([x, y]) => [x, y]);
  const image = { name: "leaf", png: png({ width: 1, height: 1, rgb: Uint8Array.of(90, 160, 55, 255) }) };
  for (const name of ["CatKit cards: fern", "Flesh cards: fern", "painted panel"]) {
    const cards = join(sheet, sheet.right(2)).of(material(name, "#fff", { image, cut: true, double: true }));
    const file = glb("fern", partsOf({ cards }, "fern")).bytes;
    const reopened = read(file);
    const again = glb("fern", reopened).bytes;
    const isCard = name !== "painted panel";
    assert.deepEqual(facts(again).materials, [name]);
    assert.equal(facts(again).parts, isCard ? 1 : 2);
    assert.equal(check(reopened).notes.some((s) => s.includes("no holes")), isCard);
  }
});

test("seams do not hide inside-out shells or make a two-sided shell show holes", () => {
  const points = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]] as const;
  const faces = [[0, 1, 2], [0, 3, 1], [0, 2, 3], [1, 3, 2]];
  const split = join(...faces.map((face) => mesh(face.map((i) => points[i]!), [[0, 1, 2]])));
  const shell = mesh(points, faces);
  for (const cover of [shell, split]) {
    const parts = partsOf({ cover }, "m");
    assert.equal(facts(glb("m", parts).bytes).inverted![0]!.inverted, 4);
    assert.match(check(parts).notes.join(), /cover is inside out at .*Reverse each face/);
    assert.deepEqual(notes({ cover: cover.of(material("foil", "#fff", { double: true })) }), []);
  }
  assert.match(notes({ cover: mesh(points, faces.map((f, i) => i ? f.toReversed() : f)) }).join(), /cover look the other way.*counter-clockwise/);
  assert.deepEqual(notes({ cover: mesh(points, faces.map((f) => f.toReversed())) }), []);
});

test("a prop can stand alone in a scene, but loose pieces still need support", () => {
  const scene = { base, cap: box(0.5, 0.1, 0.5).on(base), seat: base.left(3) };
  const report = check(partsOf(scene, "m"));
  assert.deepEqual(report.notes, []);
  assert.match(report.ideas.join(), /seat stands at least 2 m/);
  const field = join(...Array.from({ length: 8 }, (_, i) => base.right(2 * i).up(i % 2)));
  const parts = partsOf({ field }, "m");
  assert.equal(facts(glb("m", parts).bytes).floating!.length, 4);
  const loose = check(parts).notes;
  assert.equal(loose.length, 4);
  assert.match(loose.join(), /field around 2, 1.5, 0 hangs in the air.*\.down\(1\)/);
});

test("a socket has unit scale and a rigid carrier, and bone names also reach the file", () => {
  const scaled = (x: number) => check([...partsOf({ base }, "m"), { name: "socket_tip", place: { scale: [x, 1, 1] }, parts: [] }]).notes;
  assert.match(scaled(-1).join(), /socket_tip is mirrored.*socket\(/);
  assert.match(scaled(2).join(), /socket_tip needs scale 1/);
  assert.deepEqual(scaled(1), []);
  const bone = { from: [0, 0, 0], to: [0, 1, 0], rest: [0, 1, 0, 0] } as const;
  const spot = socket([0, 1, 0]).follow("axle");
  const model = (bends: boolean) => moving({ base: bends ? base.follow(() => ({ axle: 0.5, tip: 0.5 })) : base.follow("axle"), socket_tip: spot }, { bones: { axle: bone, tip: { on: "axle", to: [0, 2, 0] } } });
  assert.match(strays(model(false)).join(), /axle.socket_tip.*transformed.*follow/);
  assert.deepEqual(strays(model(true)), []);
  assert.match(strays(moving({ base }, { bones: { socket_L_tip: bone } })).join(), /socket_L_tip.*side last/);
});

test("the glint on an eye does not excuse a visible overlap nearby", () => {
  const ball = eye(0.1);
  assert.deepEqual(notes({ face: ball.stand() }), []);
  const face = join(ball, box(0.04, 0.04, 0.03).front(0.095).color("#f33"), box(0.02, 0.03, 0.02).front(0.1).color("#44f")).stand();
  const parts = partsOf({ face }, "m");
  assert.ok(facts(glb("m", parts).bytes).overlaps!.some((o) => !o.sameColor && o.samples >= 3));
  assert.match(check(parts).notes.join(), /face .*flickers/);
});

test("a shared cutout material does not hide different colours on two solids", () => {
  const paint = material("patch", "#fff", { cut: true });
  const plaque = join(base.of(paint).color("#b33"), box(0.3, 0.4, 0.4).up(0.5).front(0.3).of(paint).color("#33b"));
  const parts = partsOf({ plaque }, "m");
  assert.ok(facts(glb("m", parts).bytes).overlaps!.some((o) => !o.sameColor && o.samples >= 3));
  assert.match(check(parts).notes.join(), /plaque .*flickers/);
});

test("the default triangle limit covers the whole file and names its heaviest part", () => {
  const large = ball(1, 120).stand();
  assert.deepEqual(notes({ large }), []);
  const pair = { large, small: ball(1, 108).stand().right(4) };
  const { notes: wrong, ideas } = check(partsOf(pair, "m"));
  assert.deepEqual(wrong, []);
  assert.match(ideas.join(), /triangles are more than the 25,000 .* by default.*large has the most.*simplify\(/);
});

test("sunk can line up a kit in the script while the file still has a floating piece", () => {
  const kit = (x: number) => partsOf({ post: base.down(0.2), stone: base.right(x) }, "m");
  const said = (x: number) => check(kit(x), undefined, undefined, { post: 0.2 });
  assert.deepEqual(facts(glb("m", kit(2)).bytes).floating!.map((g) => g.parts), [["stone"]]);
  assert.deepEqual(said(2).notes, []);
  assert.match(said(2).ideas.join(), /stone begins 0.2 m above .*sunk.*floating.*separateParts/);
  // Separate boxes for a kit picture, but close enough to support each other.
  assert.deepEqual(facts(glb("m", kit(1.008)).bytes).floating, []);
  assert.doesNotMatch(said(1.008).ideas.join(), /sunk/);
});
