import assert from "node:assert/strict";
import test from "node:test";
import * as words from "../src/ts/index.ts";
import { ball, box, curve, drum, finish, join, loft, mesh, moving, person, random, rock, socket, tube, type Parts, type Point } from "../src/ts/index.ts";
import { glb } from "../src/ts/glb.ts";
import { MATERIAL } from "../src/ts/kernel.ts";
import { unpng } from "../src/ts/png.ts";
import { askedOf, linear, materials as kinds, type Shape } from "../src/ts/shape.ts";
import { check, sunkOf, type Sunk, flat, kitOf, sockets } from "../src/ts/check.ts";
import { pieces } from "../src/ts/picture.ts";
import { explain } from "../src/ts/help.ts";
import { partsOf } from "../src/ts/script.ts";
import { read } from "../src/ts/read.ts";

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
  // A finish that only a helper mentions still gets how open each place is.
  const dull = (x: number) => ({ color: "#808080", rough: 0.4 + x * 0.2 });
  assert.equal(drawn(([x]) => dull(x)), drawn(([x]) => ({ color: "#808080", rough: 0.4 + x * 0.2 })));
});

test("what a paint function can ask for is read from its text, and in doubt it is all", () => {
  const asked = (f: (...x: never[]) => unknown) => [...askedOf(f)].sort().join(" ");
  const all = asked((...x: any[]) => x);
  type Any = any;
  assert.equal(asked((p: Any) => p[0]), "");
  assert.equal(asked(([x]: Any, _here: Any) => x), "");
  assert.equal(asked((_p: Any, here: Any) => here.edge > 0.5 ? here.color : here?.hollow), "color edge hollow");
  assert.equal(asked((_p: Any, { open, edge: rim }: Any) => open * rim), "edge open");
  assert.equal(asked(function (_p: Any, h: Any) { return h.open; }), "open");
  assert.equal(asked((_p: Any, here: Any) => JSON.stringify(here)), all);
  assert.equal(asked((_p: Any, here: Any) => here["edge"]), all);
  assert.equal(asked((_p: Any, { edge = 1 }: Any) => edge), all);
  assert.equal(asked((_p: Any, { ...rest }: Any) => rest), all);
  assert.equal(asked(function () { return arguments[1]; }), all);
  assert.equal(asked(Math.max as never), all);
});

test("a piece of a kit wears as it does alone, however long the row", () => {
  const cup = drum(0.08, 0.1).up(0.05).color("#229988").glaze();
  const paint = (model: Parameters<typeof finish>[0]) => {
    const { image } = kinds[(partsOf(finish(model, 0.3, { size: 256 }), "cup").flatMap((p) => (p.shape ? [p.shape] : []))[0]!).mesh.layers.find((l) => l.id === MATERIAL)!.data[0]!]!;
    const { rgba: data } = unpng(image!.png);
    let [sum, square] = [0, 0];
    for (let k = 0; k < data.length; k += 4) (sum += data[k + 1]!), (square += data[k + 1]! ** 2);
    return Math.sqrt(square / (data.length / 4) - (sum / (data.length / 4)) ** 2);
  };
  const row = (step: number) => ({ a: cup, b: cup.right(step), c: cup.right(step * 2) });
  assert.ok(Math.abs(paint(row(0.2)) - paint(row(4))) < 1, `${paint(row(0.2))} and ${paint(row(4))}`);
});

test("a gap in a piece of a kit is told by that piece's size, however long the row", () => {
  const vial = join(box(0.05, 0.05, 0.05).up(0.025), box(0.03, 0.02, 0.03).up(0.0611));
  const row = Object.fromEntries(Array.from({ length: 8 }, (_, k) => [`vial${k}`, (k === 7 ? vial : box(0.05, 0.08, 0.05).up(0.04)).right(k * 0.15)]));
  const air = (parts: object) => check(partsOf(parts, "m")).notes.filter((s) => s.includes("in the air"));
  assert.equal(air({ vial }).length, 1);
  assert.deepEqual(air(row).map((s) => s.match(/of (\w+) around/)![1]), ["vial7"]);
});

test("a kit whose floor lies too low hears about the floor, not about every wall", () => {
  const kit = (floor: number, hat = 0) => check(partsOf({ floor: box(2, 0.2, 2).up(0.1 + floor).left(3), wall: join(box(2, 3, 0.3).up(1.5), box(0.2, 0.2, 0.2).up(3.1 + hat)), pillar: box(0.5, 3, 0.5).up(1.5).right(3) }, "kit")).notes;
  assert.deepEqual(kit(0).filter((s) => /ground|air/.test(s)), []);
  const low = kit(-0.2).filter((s) => /ground|air/.test(s));
  assert.equal(low.length, 1);
  assert.match(low[0]!, /^floor begins 0\.2 m below the ground.*\.up\(0\.2\)/);
  // What really hangs in the air is still said.
  assert.match(kit(-0.2, 0.5).join("\n"), /wall around .* hangs in the air/);
});

test("what goes into the ground on purpose is not told, and what goes deeper than it says is", () => {
  const said = (parts: object, sunk: Sunk) => check(partsOf(parts, "m"), undefined, undefined, sunk).notes.filter((s) => s.includes("the ground"));
  const post = (deep: number) => box(0.1, 1.5, 0.1).up(0.75 - deep);
  assert.match(said({ post: post(0.3) }, 0).join(), /reaches 0\.3 m below the ground\. If it should, say how deep: export const sunk = 0\.3\.$/);
  assert.deepEqual(said({ post: post(0.3) }, 0.3), []);
  assert.deepEqual(said({ post: post(0.2) }, { post: 0.3 }), []);
  assert.match(said({ post: post(0.3) }, 0.2).join(), /reaches 0\.1 m below the ground more than the 0\.2 m that sunk says/);
  // Of parts that meet, and of a kit, each has its own depth.
  assert.deepEqual(said({ post: post(0.3), rail: box(1, 0.1, 0.05).up(0.5) }, { post: 0.3 }), []);
  assert.equal(said({ post: post(0.3), rail: box(1, 1, 0.05).up(0.4) }, { post: 0.3 }).length, 1);
  const kit = { fence: post(0.3).left(1), stone: box(0.3, 0.3, 0.3).up(0.05), step: box(0.3, 0.3, 0.3).up(0.15).right(1) };
  assert.deepEqual(said(kit, { fence: 0.3, stone: 0.1 }), []);
  assert.deepEqual(said(kit, { fence: 0.3 }).map((s) => s.split(" ")[0]), ["stone"]);
  assert.throws(() => sunkOf({ gate: 1 }, partsOf(kit, "m")), /no part named "gate"\. The parts are fence, stone, step/);
  assert.throws(() => sunkOf(-1, partsOf(kit, "m")), /-1 is no depth/);
});

test("a kit is known by its pieces, whatever parts they hold, and each piece fills a picture of its own", () => {
  const post = box(0.1, 0.4, 0.1).up(0.2);
  const gate = { base: post, bar: box(0.4, 0.05, 0.05).at(0.2, 0.3, 0) };
  const parts = (model: Parameters<typeof partsOf>[0]) => partsOf(model, "kit");
  const kit = parts({ post: post.left(2), gate });
  assert.ok(kitOf(kit));
  assert.equal(check(kit).notes.filter((n) => /touches nothing/.test(n)).length, 0);
  assert.ok(!kitOf(parts({ post, gate })), "they meet");
  assert.ok(!kitOf(parts({ gate })), "one piece");
  const empty = { name: "empty", parts: [] };
  assert.equal(kitOf([...parts({ post, bar: gate.bar }), empty]), undefined, "a part with nothing in it is no piece");
  const { width, height, rgb } = pieces(kit);
  assert.deepEqual([width, height], [960, 960]);
  const tall = (from: number) => Array.from({ length: 480 }, (_, y) => y).filter((y) => Array.from({ length: 480 }, (_, x) => (y * width + x + from) * 3).some((k) => Math.abs(rgb[k]! - rgb[0]!) > 60)).length;
  assert.ok(tall(0) > 240 && tall(480) > 160, `${tall(0)} and ${tall(480)} pixels high`);
});

test("fewer radii than points and fewer colours than rings are spread evenly", () => {
  const path = Array.from({ length: 11 }, (_, k) => [0, k / 10, 0] as const);
  const wide = (s: Shape, y: number) => Math.max(...s.points.filter((p) => Math.abs(p[1] - y) < 1e-6).map((p) => p[0]));
  const horn = tube(path, [0.1, 0.3, 0.1]);
  assert.ok(Math.abs(wide(horn, 0) - 0.1) < 1e-9 && Math.abs(wide(horn, 0.5) - 0.3) < 1e-9 && Math.abs(wide(horn, 0.2) - 0.18) < 1e-9);
  assert.ok(Math.abs(wide(tube(path, [0.2]), 0.7) - 0.2) < 1e-9);
  const rings = path.map(([, y]) => [[0, y, 0], [0.1, y, 0], [0, y, -0.1]] as const);
  const seen: number[] = [];
  loft(rings, { colors: ["#000000", "#ffffff"] }).paint(([, y], here) => (Math.abs(y - 0.5) < 1e-6 && seen.push(linear(here.color)[0]), here.color));
  assert.ok(seen.length && seen.every((x) => Math.abs(x - 0.5) < 1e-6), `${seen}`);
  assert.throws(() => tube(path, []), /empty/);
});

test("types can be imported like words, finish takes its options alone, and a shape gets points to bend", () => {
  assert.ok("Point" in words && "Ink" in words && "Parts" in words);
  const bar = box(1, 0.1, 0.1);
  const more = bar.subdivide(2, 1);
  assert.deepEqual(more.size.map((x) => +x.toFixed(9)), [1, 0.1, 0.1]);
  assert.equal(new Set(more.points.map((p) => p[0].toFixed(6))).size, 5);
  const image = (s: Shape) => glb("m", [{ name: "m", shape: s, parts: [] }]).bytes;
  assert.deepEqual(image(finish(bar, { size: 64, wear: 0.2 })), image(finish(bar, 0.2, { size: 64 })));
});

test("a material nobody named is called by what it is", () => {
  const name = (s: Shape) => {
    const { bytes } = glb("m", [{ name: "m", shape: s, parts: [] }]);
    const length = new DataView(bytes.buffer, bytes.byteOffset).getUint32(12, true);
    return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length))).materials[0].name;
  };
  const s = box(1, 1, 1);
  assert.equal(name(s.color("#b5402a")), "Paint");
  assert.equal(name(s.metal()), "Metal");
  assert.equal(name(finish(s.color("#b5402a"))), "Paint");
});

test("a wrong guess says what to write instead, and never passes in silence", () => {
  const s = box(1, 1, 1) as any;
  assert.throws(() => s.scale([1, 2, 1]), /\.scale\(1, 2, 1\)/);
  assert.throws(() => s.at([1, 2, 3]), /\.at\(1, 2, 3\)/);
  assert.throws(() => s.row(3, 2), /\.row\(3, \[2, 0, 0\]\)/);
  assert.throws(() => s.move(0, 1, 0), /\.at\(0, 1, 0\)/);
  assert.throws(() => s.on([0, 1, 0]), /on: it takes the shape/);
  assert.throws(() => finish(s.color("#8a5a34").wood()).color("#ff0000"), /Colour it first/);
  assert.match(explain(new SyntaxError("The requested module 'flesh' does not provide an export named 'union'")), /a\.union\(b\)/);
  assert.match(explain(new SyntaxError("The requested module 'flesh' does not provide an export named 'sphere'")), /ball\(radius\)/);
  assert.match(explain(new TypeError("s.up is not a function")), /list or a group.*each\(group, \(shape\) => shape\.up/);
});

test("each changes every part, in groups within groups too", () => {
  const { base, rack } = words.each({ base: box(1, 1, 1), rack: { left: box(1, 1, 1), right: box(1, 1, 1) } }, (s, name) => (name === "left" ? s : s.up(2)));
  assert.deepEqual([base, rack.left, rack.right].map((s) => s.bounds.low[1]), [1.5, -0.5, 1.5]);
});

test("every normal in a file is one long, even on a face with no area", () => {
  // The last face is a line, and the one before it runs there and back.
  const s = mesh([[0, 0, 0], [1, 0, 0], [0, 1, 0], [2, 0, 0], [3, 0, 0], [4, 0, 0], [5, 0, 0]], [[0, 1, 2], [0, 1, 3], [4, 5, 6]]);
  const { bytes } = glb("m", [{ name: "m", shape: s, parts: [] }]);
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  const start = 28 + view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, start - 8)));
  const { count, bufferView, byteOffset = 0 } = json.accessors[json.meshes[0].primitives[0].attributes.NORMAL];
  const at = start + (json.bufferViews[bufferView].byteOffset ?? 0) + byteOffset;
  assert.ok(count > 3);
  for (let i = 0; i < count; i++) assert.ok(Math.abs(Math.hypot(...[0, 4, 8].map((k) => view.getFloat32(at + i * 12 + k, true))) - 1) < 1e-6);
});

test("what a part is made of stays under its paint until it is finished", () => {
  const plank = box(0.2, 1, 0.05).color("#8a5a34").wood();
  const tones = (s: Shape) => {
    const { image } = kinds[finish(s, 0).mesh.layers.find((l) => l.id === MATERIAL)!.data[0]!]!;
    return new Set(unpng(image!.png).rgba).size;
  };
  const painted = plank.paint((_, here) => here.color, 64);
  assert.ok(tones(painted) > tones(box(0.2, 1, 0.05).color("#8a5a34")) * 2, `${tones(painted)}`);
  assert.equal(kinds[finish(painted, 0).mesh.layers.find((l) => l.id === MATERIAL)!.data[0]!]!.kind, undefined);
});

test("a shape with a name that games read as a place is reported", () => {
  const said = (name: string) => check(partsOf({ [name]: box(1, 1, 1) }, "m")).notes.filter((n) => /empty place/.test(n)).length;
  assert.deepEqual(["socket", "socket_grip", "sockets", "holder"].map(said), [1, 1, 0, 0]);
});

test("bark and leaves are never metal, have no shine, and look unlike a plain shape once finished", () => {
  const post = drum(0.2, 1, 16).color("#7d563c");
  const bytes = (s: Shape) => Buffer.from(glb("m", partsOf(finish({ s }, 0, { size: 256 }), "m")).bytes).toString("base64");
  const plain = bytes(post.rough(0.92));
  for (const made of [post.bark(), post.leaf(0.92)]) {
    const m = kinds[made.mesh.layers.find((l) => l.id === MATERIAL)!.data[0]!]!;
    assert.deepEqual([m.metal, m.rough], [0, 0.92]);
    assert.notEqual(bytes(made), plain);
  }
});

test("a finished model gets a picture large enough for what was drawn on it", () => {
  const wide = (model: Parts) => {
    const all = finish(model, 0);
    return Object.values(all).map((s) => kinds[(s as Shape).mesh.layers.find((l) => l.id === MATERIAL)!.data[0]!]!.image!.png).map((png) => unpng(png).width);
  };
  const drawn = box(1, 1, 1).paint(([x]) => (x > 0 ? "#ffffff" : "#222222"), 512);
  assert.deepEqual(wide({ drawn }), [1024]);
  assert.deepEqual(wide({ drawn, table: box(4, 1, 4).right(4) }), [2048, 2048]);
  assert.deepEqual(wide({ drawn, table: box(9, 1, 9).right(9) }), [1024, 1024]);
});

test("a rock that is not split is the plainest ball", () => {
  assert.equal(rock(1, 0).mesh.starts.length - 1, 20);
  assert.throws(() => rock(1, -1), /0 or more/);
});

test("a picture too small for every piece is refused, or made larger when nobody asked for its size", () => {
  // 2,400 loose tiles, each a piece of its own.
  const tiles = join(...Array.from({ length: 400 }, (_, k) => box(0.02, 0.02, 0.02).at((k % 20) * 0.05, 0, Math.floor(k / 20) * 0.05)));
  assert.throws(() => finish(tiles, 0.3, { size: 128 }), /finish: the surface falls into 2,400 flat pieces.*size: 512/);
  assert.throws(() => tiles.paint(() => "#ff0000", 128), /paint: the surface falls into 2,400 flat pieces/);
});

test("chance takes a range, and is the same with or without one", () => {
  const [a, b, c] = [random(7), random(7), random(7)];
  const plain = Array.from({ length: 50 }, a);
  assert.deepEqual([...plain].map(b), plain);
  for (const x of plain) assert.equal(c(-20, 20), -20 + 40 * x);
  assert.ok(random(1)(3) <= 3);
  assert.throws(() => random(1)(0, NaN), /no range/);
});

test("paintFaces tells the way each face looks", () => {
  const seen: Point[] = [];
  box(2, 1, 3).paintFaces((_, { normal }) => void seen.push(normal));
  assert.deepEqual(seen.map((n) => n.map((x) => Math.round(x)).join()).sort(), ["-1,0,0", "0,-1,0", "0,0,-1", "0,0,1", "0,1,0", "1,0,0"]);
  // A face that lies elsewhere, leans and has no even sides.
  box(2, 1, 3).turn("x", 30).at(4, 5, 6).paintFaces((middle, { normal }) => {
    const out = [middle[0] - 4, middle[1] - 5, middle[2] - 6];
    const long = Math.hypot(...out);
    out.forEach((x, a) => assert.ok(Math.abs(x / long - normal[a]!) < 1e-9));
  });
});

test("paint without a size makes a picture as soon as it asks what a corner can't tell", () => {
  const pictured = (s: Shape) => s.mesh.layers.find((l) => l.id === MATERIAL)!.data.some((k) => kinds[k]!.image !== undefined);
  assert.ok(!pictured(box(1, 1, 1).paint(([, y], here) => (y > 0 ? here.color : "#aa3322"))));
  const roof = (size?: number) => box(1, 1, 1).color("#888888").paint((_, { normal }) => (normal[1] > 0.9 ? "#00ff00" : undefined), size);
  const drawn = (s: Shape) => kinds[s.mesh.layers.find((l) => l.id === MATERIAL)!.data[0]!]!.image;
  assert.ok(pictured(roof()));
  assert.deepEqual(drawn(roof()), drawn(roof(1024)));
});

test("without clips a part and a place hang on the part they follow, and nothing moves in the model", () => {
  const hut = box(1, 1, 1).pivot(0, 0.2, 0).stand();
  const door = box(0.3, 0.6, 0.1).pivot(-0.15, 0.3, 0).at(0, 0.3, 0.52);
  const knob = box(0.05, 0.05, 0.05).at(0.1, 0.3, 0.58);
  const made = (parts: object) => partsOf(parts, "m");
  const parts = made({ knob: knob.follow("door"), door: door.follow("hut"), hut, socket_lamp: socket([0, 1.2, 0]).follow("hut") });
  assert.deepEqual(flat(parts).map((p) => p.name), ["hut", "hut.door", "hut.door.knob"]);
  const { bytes } = glb("m", parts);
  const nodes = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + new DataView(bytes.buffer, bytes.byteOffset).getUint32(12, true)))).nodes as { name: string; translation: number[]; children?: number[] }[];
  const [body, leaf, lamp] = ["hut", "door", "socket_lamp"].map((n) => nodes.find((x) => x.name === n)!);
  assert.deepEqual(body!.children!.map((k) => nodes[k]!.name).sort(), ["door", "socket_lamp"]);
  const near = (a: number[], b: number[]) => a.forEach((x, k) => assert.ok(Math.abs(x - b[k]!) < 1e-6, `${a} is not ${b}`));
  near(body!.translation, hut.origin as never);
  near(leaf!.translation, door.origin.map((x, a) => x - hut.origin[a]!));
  near(lamp!.translation, [0, 1.2 - hut.origin[1], 0]);
  // Read again, all stands where it was built.
  const again = flat(read(bytes));
  for (const [name, shape] of [["hut.door", door], ["hut.door.knob", knob]] as const) near(again.find((p) => p.name === name)!.shape.bounds.low as never, shape.bounds.low as never);
  assert.deepEqual(sockets(read(bytes)).map((s) => s.name), ["socket_lamp"]);
  // Also when both turn at one place.
  const light = box(0.5, 0.5, 0.5).up(0.25).pivot(...hut.origin);
  near(flat(read(glb("m", made({ hut, light: light.follow("hut") })).bytes)).find((p) => p.name === "hut.light")!.shape.bounds.low as never, light.bounds.low as never);
  // Two huts with a door each are a kit of two pieces.
  assert.equal(kitOf(made({ a: hut, b: hut.right(3), doorA: door.follow("a"), doorB: door.right(3).follow("b") }))!.length, 2);
  // A figure shown without its bones stays as it was, and what can't be is said.
  assert.deepEqual(flat(made({ hut, hat: knob.follow("Head") })).map((p) => p.name), ["hut", "hat"]);
  assert.throws(() => made({ hut, lamp: socket([0, 1, 0]).follow("Head") }), /lamp follows "Head", but no part has that name, and nothing moves here/);
  assert.throws(() => made({ hut: hut.follow("door"), door: door.follow("hut") }), /follows .*, which follows/);
  assert.throws(() => made({ a: { post: hut }, b: { post: hut.right(2) }, door: door.follow("post") }), /2 parts have that name\. Say which: "a\.post", "b\.post"/);
});

test("wood has four looks, and each paints a plank its own way", () => {
  const plank = box(0.2, 1, 0.05).color("#8a5a34");
  const picture = (s: Shape) => {
    const done = finish(s, 0, { size: 128 });
    return Buffer.from(kinds[done.mesh.layers.find((l) => l.id === MATERIAL)!.data[0]!]!.image!.png).toString("base64");
  };
  const all = [plank.wood(), plank.wood("brushed"), plank.wood("plain"), plank.wood("weathered")].map(picture);
  assert.equal(new Set(all).size, 4);
  assert.equal(picture(plank.wood("carved")), all[0]);
  assert.equal(picture(plank.wood("plain").wood()), all[0]);
  const of = (s: Shape) => kinds[s.mesh.layers.find((l) => l.id === MATERIAL)!.data[0]!]!;
  assert.deepEqual([of(plank.wood(0.3)).rough, of(plank.wood("plain", 0.3)).rough, of(plank.wood("plain", 0.3)).wood], [0.3, 0.3, "plain"]);
  assert.throws(() => plank.wood("oak" as never), /"oak" is no look of wood\. There are "carved", "brushed", "plain", "weathered"/);
});

test("a skin gives a follower three coordinates for every root or says why it cannot", () => {
  const skin = box(1, 1, 1).follow("arm");
  assert.throws(() => ball(0.1).follow(skin, () => [0, 0] as unknown as Point), /follow: .*root.*x, y, z/);
  const dots = mesh([[0, 0, 0]], []).follow("arm");
  assert.throws(() => ball(0.1).follow(dots), /follow: .*no faces/);
});

test("an empty shape cannot be a part of a model", () => {
  const gap = mesh([], []);
  assert.throws(() => partsOf(gap, "lid"), /lid.*no faces/);
  assert.throws(() => partsOf({ case: { lid: gap } }, "kit"), /case.lid.*no faces/);
  assert.throws(() => words.moving({ lid: gap }), /lid.*no faces/);
});

test("a named follow detects dotted paths that name two parts", () => {
  const lid = box(1, 1, 1);
  assert.throws(() => partsOf({ "kit.lid": lid, kit: { lid: lid.up(2) }, lamp: lid.follow("kit.lid") }, "kit"), /kit\.lid.*same path/);
});

test("following a rigid surface keeps the whole weight on its part", () => {
  const lid = ball(1, 16).follow("base");
  const handle = ball(1, 10).up(1).follow(lid);
  const parts = partsOf({ kit: { handle }, lid, base: box(1, 1, 1) }, "m");
  assert.deepEqual(flat(parts).map((p) => p.name), ["base", "base.handle", "base.lid"]);
});

test("an emptied group leaves no socket behind when its part moves away", () => {
  const lid = box(1, 1, 1);
  const parts = partsOf({ kit: { fittings: { handle: lid.follow("lid") } }, lid, socket_key: socket([0, 0, 0]) }, "m");
  assert.deepEqual(sockets(read(glb("m", parts).bytes)).map((s) => s.name), ["socket_key"]);
  // The hands and feet of a stiff figure have no shape of their own, and are bones all the same.
  const robot = moving({ trunk: box(0.3, 0.5, 0.2).up(1.1).follow("Chest"), socket_hat: socket([0, 1.7, 0]).follow("Head") }, { bones: person(1.7), clips: { nod: { Head: { 0: {}, 1: { turn: [9, 0, 0] } } } } });
  assert.deepEqual(sockets(read(glb("robot", robot.parts, robot).bytes)).map((s) => s.name), ["socket_hat"]);
});

test("a word given the wrong thing says what it takes", () => {
  const any = (shape: Shape) => shape as unknown as Record<string, (...given: unknown[]) => unknown>;
  assert.throws(() => any(box(1, 1, 1)).glow!(2), /glow: give a colour/);
  assert.throws(() => any(box(1, 1, 1)).morph!("wide"), /morph: give a name and a function/);
  assert.throws(() => any(box(1, 1, 1)).paintFaces!("#fff"), /paintFaces: give a function/);
  assert.throws(() => any(box(1, 1, 1)).down!(), /down/);
});
