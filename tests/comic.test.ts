import assert from "node:assert/strict";
import { test } from "node:test";
import { check } from "../src/ts/check.ts";
import { facts } from "../src/ts/facts.ts";
import { glb } from "../src/ts/glb.ts";
import { ball, box, comic, join, material, moving, type Shape } from "../src/ts/index.ts";
import { MATERIAL } from "../src/ts/kernel.ts";
import { picture } from "../src/ts/picture.ts";
import { open, read } from "../src/ts/read.ts";
import { lined, materials } from "../src/ts/shape.ts";

const part = (shape: Shape, name = "thing") => ({ name, shape, parts: [] });
const said = (file: Uint8Array) => JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + new DataView(file.buffer, file.byteOffset).getUint32(12, true))));
const looks = (s: Shape) => [...new Set(s.mesh.layers.find((l) => l.id === MATERIAL)!.data)].map((k) => materials[k]!);
const seen = (shape: Shape) => {
  const { rgb } = picture([part(shape)], { size: 64, from: [[0, 0, 1]], bare: true });
  const colors = new Map<string, number>();
  for (let k = 0; k < rgb.length; k += 3) colors.set(rgb.subarray(k, k + 3).join(), (colors.get(rgb.subarray(k, k + 3).join()) ?? 0) + 1);
  return colors;
};

test("an unlit material is written, read back and drawn in its own colour on every side", () => {
  const thing = ball(1).of(material("sign", "#c04020", { unlit: true }));
  const file = glb("m", [part(thing)]).bytes;
  const json = said(file);
  assert.deepEqual(json.extensionsUsed, ["KHR_materials_unlit"]);
  assert.deepEqual(json.materials[0].extensions, { KHR_materials_unlit: {} });
  assert.equal(looks(read(file)[0]!.shape!)[0]!.unlit, true);
  assert.ok([...seen(thing).values()].filter((n) => n > 500).length === 2, "the ground and one colour");
  assert.ok(seen(ball(1).color("#c04020")).size > 100);
});

test("a line around a shape shows in files and pictures, and nobody measures it", () => {
  const plain = box(1, 1, 1).color("#808080").stand();
  const thing = plain.outline(0.02);
  assert.deepEqual(thing.size, plain.size);
  const { bytes, triangles } = glb("m", [part(thing)]);
  assert.equal(triangles, 24);
  const [mat] = said(bytes).materials.filter((m: { extras?: { line?: string } }) => m.extras?.line);
  assert.ok(mat && !mat.doubleSided && mat.extensions.KHR_materials_unlit);
  assert.deepEqual(check([part(thing)]).notes, []);
  const again = read(bytes);
  assert.deepEqual(check(again).size, [1, 1, 1]);
  assert.deepEqual(check(again).notes, []);
  assert.equal(facts(bytes).objects[0]!.triangles, 12);
  // Seen again from the file, as it was drawn from the script.
  const dark = (s: Shape) => [...seen(s)].filter(([c]) => c.split(",").every((x) => +x < 60)).reduce((n, [, k]) => n + k, 0);
  assert.equal(dark(plain), 0);
  assert.ok(dark(thing) > 50);
  assert.ok(dark(again[0]!.shape!) > 50);
  assert.equal(lined(thing.outline(0)).mesh.starts.length, plain.mesh.starts.length);
  assert.throws(() => plain.outline(-1), /outline: width is -1/);
});

test("a line grows with its shape and leaves out glass", () => {
  const reach = (s: Shape) => lined(s).size[0] - s.size[0];
  const thing = box(1, 1, 1).outline(0.02);
  assert.ok(Math.abs(reach(thing.scale(3)) - reach(thing) * 3) < 1e-9);
  assert.equal(reach(box(1, 1, 1).glass().outline(0.02)), 0);
});

test("bones and morphs move the line along", () => {
  const thing = ball(0.5).morph("wide", ([x, y, z]) => [x * 1.5, y, z]).stand().outline(0.02).follow("rod");
  const motion = moving({ thing, foot: box(0.2, 0.2, 0.2).stand().follow("root") }, { bones: { root: { from: [0, 0, 0], to: [0, 0.1, 0] }, rod: { on: "root", from: [0, 0.1, 0], to: [0, 1, 0] } }, clips: { go: { rod: { 0: {}, 1: { move: [2, 0, 0] } }, thing: { 0: {}, 1: { wide: 1 } } } } });
  const file = glb("m", motion.parts, motion).bytes;
  const flat = (ps: ReturnType<typeof read>): Shape[] => ps.flatMap((p) => [...(p.shape ? [p.shape] : []), ...flat(p.parts)]);
  const largest = (at: number) => flat(read(file, { clip: 0, at })).sort((a, b) => b.size[1] - a.size[1])[0]!;
  const [still, gone] = [largest(0), largest(1)];
  assert.ok(looks(gone).some((m) => m.line));
  assert.ok(Math.abs(gone.middle[0] - still.middle[0] - 2) < 0.01);
  assert.ok(gone.size[0] > still.size[0] + 0.45);
  assert.ok(open(file).clips.length === 1);
});

test("a comic has two tones for a colour, keeps glass and is the same each time", () => {
  const make = () => comic({ body: ball(1).color("#c04020").stand(), pane: box(0.5, 0.5, 0.1).at(0, 1, 1.02).glass(), lamp: ball(0.2).at(0, 2, 0).glow(["#ff0000", "#ffff00"]) }, { size: 256 });
  const { body, pane, lamp } = make();
  assert.ok(looks(body).every((m) => m.unlit && m.image && !m.metal));
  assert.ok(looks(lamp).every((m) => !m.unlit && m.shine));
  assert.ok(looks(pane).every((m) => !m.unlit && m.glass));
  const often = [...seen(comic(ball(1).color("#a0a0a0"), { size: 256 }))].sort((a, b) => b[1] - a[1]).slice(1, 3).map(([c]) => c.split(",").map(Number));
  // Grey, and a darker grey with some blue in it.
  const [light, shade] = often.sort((a, b) => b[0]! - a[0]!) as [number[], number[]];
  assert.ok(light[0]! > shade[0]! + 30);
  assert.ok(Math.abs(light[2]! - light[0]!) < 3 && shade[2]! > shade[0]! + 5);
  const file = (m: ReturnType<typeof make>) => Buffer.from(glb("m", [part(m.body), part(m.pane, "pane")]).bytes);
  assert.ok(file(make()).equals(file(make())));
  assert.throws(() => comic(box(1, 1, 1), { line: -1 }), /comic: a line/);
});

test("a finished shape and one joined from two keep their lines", () => {
  const two = join(box(1, 1, 1).outline(0.02, "#200000"), box(1, 1, 1).at(2, 0, 0).outline(0.02, "#000020"));
  assert.equal(looks(lined(two)).filter((m) => m.line).length, 2);
  assert.equal(looks(lined(comic({ two }, { line: 0, size: 64 }).two)).filter((m) => m.line).length, 0);
});
