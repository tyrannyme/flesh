// The facts of finished GLB files, made here by hand. Run with `node --test tests/facts.test.ts`.

import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { check } from "../src/ts/check.ts";
import { facts, round } from "../src/ts/facts.ts";
import { glb } from "../src/ts/glb.ts";
import { load } from "../src/ts/kernel.ts";
import { picture } from "../src/ts/picture.ts";
import { read, surfaces } from "../src/ts/read.ts";
import { png } from "../src/ts/png.ts";
import { box, join, material, type Shape } from "../src/ts/shape.ts";

if (process.env["FLESH_WASM"]) load(new Uint8Array(fs.readFileSync(process.env["FLESH_WASM"])));

type Lists = Record<string, { type: string; kind: number; data: number[] }>;

/** A GLB as other programs write them: `json` with names of lists where it wants accessors, and `pictures` as PNG files. */
function file(json: any, lists: Lists, pictures: Uint8Array[] = []): Uint8Array {
  const views: { byteOffset: number; byteLength: number }[] = [];
  const bytes: Buffer[] = [];
  const add = (b: Buffer) => {
    const full = Buffer.concat([b, Buffer.alloc(-b.length & 3)]);
    views.push({ byteOffset: bytes.reduce((n, x) => n + x.length, 0), byteLength: b.length });
    bytes.push(full);
    return views.length - 1;
  };
  const names = Object.keys(lists);
  const accessors = Object.values(lists).map(({ type, kind, data }) => ({
    bufferView: add(Buffer.from((kind === 5126 ? Float32Array.from(data) : kind === 5123 ? Uint16Array.from(data) : Uint8Array.from(data)).buffer)),
    componentType: kind, type, count: data.length / { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type]!,
  }));
  const images = pictures.map((p) => ({ mimeType: "image/png", bufferView: add(Buffer.from(p)) }));
  const text = JSON.stringify({ asset: { version: "2.0" }, scene: 0, ...json, accessors, bufferViews: views, ...(images.length ? { images, textures: images.map((_, source) => ({ source })) } : {}) }, (_, x) => (typeof x === "string" && x.startsWith("@") ? names.indexOf(x.slice(1)) : x));
  const head = Buffer.from(text.padEnd(Math.ceil(Buffer.byteLength(text) / 4) * 4));
  const body = Buffer.concat(bytes);
  const out = Buffer.alloc(28);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(28 + head.length + body.length, 8);
  out.writeUInt32LE(head.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  const second = Buffer.alloc(8);
  second.writeUInt32LE(body.length, 0);
  second.writeUInt32LE(0x004e4942, 4);
  return new Uint8Array(Buffer.concat([out.subarray(0, 20), head, second, body]));
}

const CORNERS = [0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3];
const block = (low: number[], high: number[]) => [0, 1, 2, 3, 4, 5, 6, 7].flatMap((k) => [k & 4 ? high[0]! : low[0]!, k & 2 ? high[1]! : low[1]!, k & 1 ? high[2]! : low[2]!]);
const points = (data: number[]) => ({ type: "VEC3", kind: 5126, data });
const order = { type: "SCALAR", kind: 5123, data: CORNERS };
const nodes = (...all: any[]) => ({ scenes: [{ nodes: all.map((_, k) => k) }], nodes: all });

test("numbers are rounded the way Python does", () => {
  assert.deepEqual([round(0.015625, 5), round(0.046875, 5), round(-0.015625, 5), round(2.5, 0), round(1.00005, 4), round(-0.000001, 4) + 0], [0.01562, 0.04688, -0.01562, 2, 1.0001, 0]);
});

test("a block on a block touches it, one above hangs, and Y up becomes Z up", () => {
  const f = facts(file({
    ...nodes({ name: "Foot", mesh: 0 }, { name: "Top", mesh: 1 }, { name: "Top", mesh: 1, translation: [0, 1.5, 0] }, { name: "Grip", translation: [0, 1, 0] }),
    meshes: [{ primitives: [{ attributes: { POSITION: "@foot" }, indices: "@order" }] }, { primitives: [{ attributes: { POSITION: "@top" }, indices: "@order" }] }],
  }, { foot: points(block([-1, 0, -1], [1, 1, 3])), top: points(block([-0.5, 1, -0.5], [0.5, 2, 0.5])), order }));
  assert.deepEqual(f.objects.map((o) => o.name), ["Foot", "Top", "Top.001"]);
  assert.deepEqual([f.objects[0]!.min, f.objects[0]!.max], [[-1, -3, 0], [1, 1, 1]]);
  assert.deepEqual([f.parts, f.empties, f.materials], [3, ["Grip"], []]);
  // Two solids that share a plane don't pass through each other.
  assert.deepEqual(f.pairs!.map((p) => [...p.parts, p.crossing, p.distance]), [["Foot", "Top", false, 0]]);
  assert.deepEqual(f.floating!.map((g) => [g.parts, g.above]), [[["Top.001"], 2.5]]);
  assert.deepEqual([f.overlaps, f.gaps, f.inverted, f.nonManifold], [[], [], [], []]);
  assert.deepEqual(f.grid.offsets, [[0, 0.5, 1.5, 2], [0, 2.5, 3.5, 4], [0, 1, 2, 2.5, 3.5]]);
});

/** A plate and a smaller one a hair above it, both facing up. */
const sheets = (look: (k: number) => any, lists: Lists, rest: any = {}, pictures: Uint8Array[] = []) => {
  const plate = (r: number, y: number) => points([-r, y, -r, -r, y, r, r, y, r, r, y, -r]);
  return facts(file({ ...nodes({ mesh: 0 }), meshes: [{ name: "Sign", primitives: [0, 1].map((k) => ({ ...look(k), attributes: { POSITION: `@p${k}`, ...look(k).attributes }, indices: "@two" })) }], ...rest }, { p0: plate(1, 0), p1: plate(0.4, 0.0002), two: { type: "SCALAR", kind: 5123, data: [0, 1, 2, 0, 2, 3] }, ...lists }, pictures));
};
const flicker = (f: ReturnType<typeof facts>) => f.overlaps!.map((o) => [o.parts.join(), Boolean(o.sameColor), o.samples > 100]);

test("two sheets in one plane flicker in two colours, whatever gives them those", () => {
  const paint = (c: number[]) => ({ type: "VEC3", kind: 5121, data: [c, c, c, c].flat() });
  const uv = (u: number) => ({ type: "VEC2", kind: 5126, data: [u, 0.5, u, 0.5, u, 0.5, u, 0.5] });
  // By material, with none on the first.
  assert.deepEqual(flicker(sheets((k) => (k ? { material: 0 } : {}), {}, { materials: [{ name: "Red" }] })), [["Sign,Sign", false, true]]);
  assert.deepEqual(flicker(sheets(() => ({}), {})), []);
  // On the points of one material, and the same twice.
  const colors = (k: number) => ({ material: 0, attributes: { COLOR_0: `@c${k}` } });
  assert.deepEqual(flicker(sheets(colors, { c0: paint([255, 0, 0]), c1: paint([0, 0, 255]) }, { materials: [{}] })), [["Sign,Sign", false, true]]);
  assert.deepEqual(flicker(sheets(colors, { c0: paint([255, 0, 0]), c1: paint([255, 0, 0]) }, { materials: [{}] })), []);
  // In a picture, half red and half blue, by the second set of places on it.
  const strip = png({ width: 8, height: 1, rgb: Uint8Array.from([0, 1, 2, 3, 4, 5, 6, 7].flatMap((x) => (x < 4 ? [255, 0, 0] : [0, 0, 255]))) });
  const materials = [{ pbrMetallicRoughness: { baseColorTexture: { index: 0, texCoord: 1 } } }];
  const on = (k: number) => ({ material: 0, attributes: { TEXCOORD_0: "@u0", TEXCOORD_1: `@u${k}` } });
  assert.deepEqual(flicker(sheets(on, { u0: uv(0.2), u1: uv(0.8) }, { materials }, [strip])), [["Sign,Sign", false, true]]);
  assert.deepEqual(flicker(sheets(on, { u0: uv(0.2), u1: uv(0.3) }, { materials }, [strip])), []);
});

test("a skin stands where its bones hold it, a mirrored part is not inside out, and empty parts are none", () => {
  const f = facts(file({
    scenes: [{ nodes: [0, 1, 4, 5] }],
    nodes: [
      { name: "Body", mesh: 0, skin: 0, translation: [9, 9, 9] },
      { name: "Rig", children: [2] }, { name: "Hip", translation: [0, 3, 0], children: [3] }, { name: "Head" },
      { name: "Left", mesh: 1, scale: [-1, 1, 1], translation: [5, 0, 0] }, { name: "Nothing", mesh: 2 },
    ],
    skins: [{ joints: [2, 3] }],
    meshes: [
      { primitives: [{ attributes: { POSITION: "@cube", JOINTS_0: "@joints", WEIGHTS_0: "@weights" }, indices: "@order" }] },
      { primitives: [{ attributes: { POSITION: "@cube" }, indices: "@order" }, { mode: 1, attributes: { POSITION: "@cube" } }] },
      { primitives: [{ attributes: { POSITION: "@none" } }] },
    ],
  }, {
    cube: points(block([0, 0, 0], [1, 1, 1])), order, none: points([]),
    joints: { type: "VEC4", kind: 5121, data: Array.from({ length: 8 }, () => [0, 1, 0, 0]).flat() },
    weights: { type: "VEC4", kind: 5126, data: Array.from({ length: 8 }, () => [0.5, 0.5, 0, 0]).flat() },
  }));
  assert.deepEqual(f.objects.map((o) => [o.name, o.triangles, o.min, o.max]), [["Body", 12, [0, -1, 3], [1, 0, 4]], ["Left", 12, [4, -1, 0], [5, 0, 1]]]);
  assert.deepEqual([f.empties, f.inverted], [[], []]);
});

test("what passes through, looks inward, leaves a slit or crowds an edge is found", () => {
  const one = (...parts: { co: number[]; order?: number[] }[]) => facts(file({
    ...nodes(...parts.map((_, k) => ({ name: `P${k}`, mesh: k }))),
    meshes: parts.map((_, k) => ({ primitives: [{ attributes: { POSITION: `@p${k}` }, indices: `@o${k}` }] })),
  }, Object.fromEntries(parts.flatMap(({ co, order: turns }, k) => [[`p${k}`, points(co)], [`o${k}`, { type: "SCALAR", kind: 5123, data: turns ?? CORNERS }]]))));
  const wall = { co: block([0, 0, 0], [2, 2, 0.1]) };
  const post = one(wall, { co: block([0.9, 0.9, -1], [1.1, 1.1, 1]) });
  assert.deepEqual(post.pairs!.map((p) => [p.crossing, p.distance]), [[true, 0]]);
  // Buried whole in the wall: attached, not crossing.
  assert.deepEqual(one(wall, { co: block([1, 1, 0.04], [1.02, 1.02, 0.06]) }).pairs!.map((p) => [p.crossing, p.distance]), [[false, 0]]);
  assert.deepEqual(one({ co: wall.co, order: [...CORNERS].reverse() }).inverted!.map((i) => [i.faces, i.inverted, i.open]), [[12, 12, undefined]]);
  assert.deepEqual(one({ co: wall.co, order: [...CORNERS.slice(6), 1, 0, 3, 2, 0, 3].slice(0, 33) }).inverted!.map((i) => [i.inverted, i.open]), [[1, true]]);
  // Lines start a tenth of a millimetre off the edge, as CatKit has it.
  assert.deepEqual(one(wall, { co: block([0, 2.04, 0], [2, 3, 0.1]) }).gaps!.map((g) => [g.parts.join(), g.width]), [["P0,P1", 0.0399]]);
  // A sheet that stands on an edge of the wall, and a triangle of no width on another, which is nothing.
  const fin = one({ co: [...wall.co, 0, 3, 0], order: [...CORNERS, 6, 2, 8, 0, 0, 1] });
  assert.deepEqual([fin.nonManifold!.map((n) => [n.name, n.edges]), fin.objects[0]!.degenerate], [[["P0", 1]], 1]);
});

test("nothing at all has facts too", () => {
  const f = facts(file(nodes({ name: "Empty" }), {}));
  assert.deepEqual([f.objects, f.parts, f.grid.faces], [[], 0, 0]);
});

test("a build says what the facts would have CatKit refuse, and nothing of slivers and like colours", () => {
  const body = box(1, 1, 1).color("#c33");
  const sign = box(0.4, 0.4, 0.4).at(0, 0, 0.3);
  const cases: [string, Record<string, Shape>, boolean][] = [
    ["flush", { body, sign: sign.color("#33c") }, true],
    ["like colours", { body, sign: sign.color("#c33") }, false],
    ["sunk", { body, sign: sign.at(0, 0, -0.05).color("#33c") }, false],
    ["one part", { body: join(body, sign.color("#33c")) }, true],
    ["a chip that leans a little", { body, sign: box(0.02, 0.4, 0.02).turn("y", 1.7).at(0, 0, 0.49).color("#33c") }, true],
    ["a board that crosses", { body, sign: box(0.4, 0.4, 0.02).turn("y", 1.7).at(0, 0, 0.49).color("#33c") }, false],
    ["a sliver", { body, sign: box(1, 1, 0.4).at(0.9995, 0.9995, 0.3).color("#33c") }, false],
  ];
  for (const [name, shapes, bad] of cases) {
    const parts = Object.entries(shapes).map(([part, shape]) => ({ name: part, shape, parts: [] }));
    const refused = facts(glb("model", parts).bytes).overlaps!.some((o) => !o.sameColor && o.samples >= 3);
    const said = check(parts).notes.filter((n) => n.includes("flickers"));
    assert.deepEqual([refused, said.length], [bad, bad ? 1 : 0], `${name}: ${said}`);
  }
});

test("a row finds faces 5 mm apart by the size of the file and names both joined pieces", () => {
  const row = (gap: number, far: number) => {
    const body = box(1, 1, 1).stand().color("#b33");
    const badge = box(0.4, 0.3, 0.2).at(0, 0.5, 0.4 + gap).color("#33b");
    const parts = [{ name: "sign", shape: join(body, badge), parts: [] }, { name: "post", shape: body.right(far), parts: [] }];
    const refused = facts(glb("row", parts).bytes).overlaps!.some((o) => !o.sameColor && o.samples >= 3);
    const { notes, ideas } = check(parts);
    const said = [...notes.filter((n) => n.includes("flickers")), ...ideas.filter((n) => n.includes("the whole row"))];
    assert.equal(said.length, Number(refused), String(said));
    return said.join();
  };
  // It doesn't flicker on a sign of this size, but the file is refused.
  assert.match(row(0.005, 24), /sign .*0.4 × 0.3 × 0.2 m.*5 mm apart.*at .*measures the whole row.*Move one/);
  assert.match(row(0, 24), /sign .*1 × 1 × 1 m.*lie in one plane.*flickers/);
  assert.equal(row(0.005, 3), "");
  assert.equal(row(0.009, 24), "");
});

test("the material on an earlier piece cannot hide a later overlap", () => {
  const leaf = box(0.1, 0.1, 0.1).right(1).of(material("patch", "#fff", { cut: true }));
  const part = join(leaf, leaf.right(1), box(1, 1, 1).color("#e11"), box(0.4, 0.4, 0.4).front(0.3).color("#11e"));
  assert.match(check([{ name: "board", shape: part, parts: [] }]).notes.join(), /board .*flickers/);
});

test("a transformed second UV set colours the same places in pictures and checks", () => {
  const image = png({ width: 2, height: 1, rgb: Uint8Array.of(255, 0, 0, 0, 0, 255) });
  const uv = (x: number, y: number) => ({ type: "VEC2", kind: 5126, data: Array(4).fill([x, y]).flat() });
  const transform = { texCoord: 1, offset: [1.25, 0], scale: [2, 2], rotation: Math.PI / 2 };
  const page = { index: 0, extensions: { KHR_texture_transform: transform } };
  const draw = (mode: number, glow: boolean) => {
    const attributes = { POSITION: "@p", TEXCOORD_0: "@a", TEXCOORD_1: "@b" };
    const material = {
      pbrMetallicRoughness: { baseColorTexture: page, ...(glow && { baseColorFactor: [0, 0, 0, 1] }) },
      ...(glow ? { emissiveTexture: { index: 0 }, emissiveFactor: [1, 1, 1] } : { extensions: { KHR_materials_unlit: {} } }),
    };
    const bytes = file({ ...nodes({ mesh: 0 }), meshes: [{ primitives: [{ mode, attributes, material: 0 }] }], materials: [material] },
      { p: points([-1, -1, 0, 1, -1, 0, ...(mode === 5 ? [-1, 1, 0, 1, 1, 0] : [1, 1, 0, -1, 1, 0])]), a: uv(0.25, 0.5), b: uv(0.25, 0.25) }, [image]);
    const surface = surfaces(bytes).objects[0]!;
    assert.equal(surface.looks.length, 2);
    assert.ok(Math.abs(surface.uvs[0]! - 0.75) < 1e-6 && Math.abs(surface.uvs[1]! - 0.5) < 1e-6);
    const { rgb } = picture(read(bytes), { size: 64, bare: true, sides: true, cameras: [{ at: [0, 0, 10], to: [0, 0, 0], wide: 0.4 }] });
    for (const x of [23, 40]) {
      const k = (32 * 64 + x) * 3;
      assert.ok(rgb[k + (glow ? 0 : 2)]! > rgb[k + (glow ? 2 : 0)]! + 120, String(rgb.slice(k, k + 3)));
    }
  };
  draw(5, false);
  draw(6, true);
});

test("a picture in a data URI draws and measures like one in the binary chunk", () => {
  const image = png({ width: 2, height: 1, rgb: Uint8Array.of(255, 0, 0, 255, 0, 255, 0, 0) });
  const draw = (uri?: string) => file({
    ...nodes({ mesh: 0 }),
    meshes: [{ primitives: [{ attributes: { POSITION: "@p", TEXCOORD_0: "@u" }, material: 0 }] }],
    materials: [{ alphaMode: "MASK", pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
    textures: [{ source: 0 }], images: [{ name: "flag", uri }],
  }, { p: points([-1, -1, 0, 1, -1, 0, 1, 1, 0]), u: { type: "VEC2", kind: 5126, data: [0, 1, 1, 1, 1, 0] } }, uri ? [] : [image]);
  const inline = draw(`data:image/png;base64,${Buffer.from(image).toString("base64")}`);
  assert.deepEqual(facts(inline).cutouts, facts(draw()).cutouts);
  assert.equal(facts(inline).cutouts?.[0]?.hidden, 0.5);
  const see = (bytes: Uint8Array) => picture(read(bytes), { size: 64, bare: true }).rgb;
  assert.deepEqual(see(inline), see(draw()));
  for (const tryIt of [read, facts]) assert.throws(() => tryIt(draw("flag.png")), /flag.*Embed/);
});
