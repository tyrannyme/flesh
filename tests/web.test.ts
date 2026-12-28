// What a model loses for a game that is downloaded, and what it keeps.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { glb, type Meant, type Part } from "../src/ts/glb.ts";
import { MORPH, WEIGHT, type Layer } from "../src/ts/kernel.ts";
import { picture } from "../src/ts/picture.ts";
import { png, unpng } from "../src/ts/png.ts";
import { open, read } from "../src/ts/read.ts";
import { ball, box, material, moving, type Shape } from "../src/ts/index.ts";
import { Shape as Made, type Texture } from "../src/ts/shape.ts";
import { halved, shows, webOf } from "../src/ts/web.ts";

/** A picture of 1024 pixels each way whose pixels repeat by twos. */
const squares = (...four: number[][]): Texture => {
  const rgb = new Uint8Array(1024 * 1024 * 3);
  for (let k = 0; k < 1024 * 1024; k++) rgb.set(four[(k % 2) + 2 * ((k >> 10) % 2)]!, k * 3);
  return { name: "squares", png: png({ width: 1024, height: 1024, rgb }) };
};
const first = (file: Uint8Array) => [...unpng(file).rgba.subarray(0, 3)];
const json = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + new DataView(bytes.buffer).getUint32(12, true))));

test("a picture at half its width has the light of the whole one, and bumps stay one long", () => {
  const [black, white] = [[0, 0, 0], [255, 255, 255]];
  const { png: file, from, to } = halved(squares(black, white, white, black), 0)!;
  assert.deepEqual([from, to, unpng(file).width], [1024, 512, 512]);
  // Half the light is the number 188, not 128.
  first(file).forEach((x) => assert.ok(Math.abs(x - 188) <= 1, `${x}`));
  first(halved(squares(black, white, white, black), 1)!.png).forEach((x) => assert.ok(Math.abs(x - 128) <= 2, `${x}`));
  assert.deepEqual(first(halved(squares([128, 128, 255], [128, 128, 255], [128, 128, 255], [128, 128, 255]), 2)!.png), [128, 128, 255]);
  const lean = first(halved(squares([218, 128, 218], [38, 128, 218], [218, 128, 218], [38, 128, 218]), 2)!.png);
  assert.ok(lean[2]! >= 254, `${lean}`);
});

test("a small picture and one of hard pixels stay", () => {
  assert.equal(halved({ name: "small", png: png({ width: 512, height: 512, rgb: new Uint8Array(512 * 512 * 3) }) }, 0), undefined);
  assert.equal(halved({ ...squares([0, 0, 0], [9, 9, 9], [0, 0, 0], [9, 9, 9]), hard: true }, 0), undefined);
});

test("bumps are left out where they hardly show, and a script keeps what it wants", () => {
  const flat = squares([128, 128, 255], [130, 128, 255], [128, 128, 255], [128, 126, 255]);
  const deep = squares([218, 128, 218], [128, 128, 255], [128, 128, 255], [128, 128, 255]);
  assert.ok(!shows(flat) && shows(deep));
  const made = (bumps: Texture, web: Meant["web"]) => {
    const { bytes, flat, smaller } = glb("it", [{ name: "it", shape: box(1, 1, 1).of(material("skin", "#ffffff", { bumps })), parts: [] }], {}, { web });
    return [json(bytes).materials[0].normalTexture !== undefined, flat, smaller];
  };
  assert.deepEqual(made(flat, undefined), [true, [], []]);
  assert.deepEqual(made(flat, {}), [false, ["skin"], []]);
  assert.deepEqual(made(flat, { bumps: true, half: false }), [true, [], []]);
  assert.deepEqual(made(deep, {}), [true, [], ["1024 → 512"]]);
  assert.deepEqual(made(deep, { bumps: false }), [false, ["skin"], []]);
  assert.throws(() => webOf({ size: 512 }), /web: there is no "size".*half: false, bumps: true/);
  assert.throws(() => webOf({ half: 2 }), /half is 2/);
  assert.throws(() => webOf("whole"), /no choice/);
});

const half = Math.sqrt(0.5);
const layer = (id: number, width: number, data: number[]): Layer => ({ id, on: 0, width, mixes: true, data: Float64Array.from(data) });
const points = (s: Shape) => Array.from({ length: s.mesh.co.length / 3 }, (_, i) => [...s.mesh.co.subarray(i * 3, i * 3 + 3)]);

/** An arm of two bones that bend a painted post, and beside it a part that turns, holds another and swells. */
function works() {
  const post = box(0.3, 2, 0.3).at(0, 1, 0).subdivide(2).color("#c04030");
  const bent = new Made({ ...post.mesh, layers: [...post.mesh.layers, layer(WEIGHT, 2, points(post).flatMap(([, y]) => [1 - y! / 2, y! / 2])), layer(MORPH, 3, points(post).flatMap(([, y]) => [0, y! > 1 ? 0.5 : 0, 0]))] });
  const drop = ball(0.3, 16).paint(([, y]) => (y > 0 ? "#ffffff" : "#204080"));
  const swells = new Made({ ...drop.mesh, layers: [...drop.mesh.layers, layer(MORPH, 3, points(drop).flatMap((p) => p.map((x) => x * 3)))] });
  const parts: Part[] = [
    { name: "upper", parts: [{ name: "lower", place: { at: [0, 1, 0] }, parts: [] }] },
    { name: "post", shape: bent, skeleton: "arm", morphs: ["tall"], parts: [] },
    { name: "drop", shape: swells, morphs: ["fat"], place: { at: [1.3, 0.5, 0] }, parts: [{ name: "hat", shape: box(0.2, 0.1, 0.2), place: { at: [0, 0.35, 0] }, parts: [] }] },
  ];
  return {
    parts,
    skeletons: [{ name: "arm", bones: ["upper", "lower"] }],
    clips: [{ name: "wave", tracks: [
      { part: "lower", what: "turn" as const, times: [0, 1], values: [0, 0, 0, 1, 0, 0, half, half] },
      { part: "drop", what: "turn" as const, times: [0, 1], values: [0, 0, 0, 1, 0, 0, half, half] },
      { part: "drop", what: "morphs" as const, times: [0, 1], values: [0, 0.5] },
      { part: "post", what: "morphs" as const, times: [0, 1], values: [0, 1] },
    ] }],
  };
}

test("a packed model is smaller, stands and moves as the other does, and comes back with the same names", () => {
  const made = works();
  const [plain, packed] = [glb("it", made.parts, made).bytes, glb("it", made.parts, made, { packed: true }).bytes];
  assert.deepEqual(json(packed).extensionsRequired, ["KHR_mesh_quantization"]);
  assert.equal(json(plain).extensionsRequired, undefined);
  assert.ok(packed.length < plain.length * 0.75, `${packed.length} of ${plain.length}`);
  const [a, b] = [open(plain), open(packed)];
  const names = (parts: Part[]): unknown => parts.map((p) => [p.name, p.morphs, p.skeleton, p.place, names(p.parts)]);
  assert.deepEqual(names(b.parts), names(a.parts));
  assert.deepEqual(b.clips.map((c) => c.tracks.map((t) => [t.part, t.what])), a.clips.map((c) => c.tracks.map((t) => [t.part, t.what])));
  for (const at of [0, 0.5, 1]) {
    const flat = (parts: Part[]): Part[] => parts.flatMap((p) => [p, ...flat(p.parts)]);
    const [x, y] = [plain, packed].map((file) => flat(read(file, { clip: 0, at })));
    x!.forEach((p, k) => {
      if (!p.shape) return assert.equal(y![k]!.shape, undefined);
      for (const end of ["low", "high"] as const) p.shape.bounds[end].forEach((v, i) => assert.ok(Math.abs(v - y![k]!.shape!.bounds[end][i]!) < 0.006, `${p.name} at ${at}: ${v} and ${y![k]!.shape!.bounds[end][i]}`));
    });
    const [p, q] = [plain, packed].map((file) => picture(read(file, { clip: 0, at }), { size: 160 }).rgb);
    assert.ok(p!.reduce((n, v, k) => n + Math.abs(v - q![k]!), 0) / p!.length < 0.3);
  }
});

test("the command says what it made smaller, and draws what the file holds", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flesh-"));
  const flesh = (...args: string[]) => spawnSync(process.execPath, [path.join(import.meta.dirname, "../src/ts/main.ts"), ...args], { cwd: dir, encoding: "utf8" });
  const width = () => { const { json: said, bytes } = (() => { const file = fs.readFileSync(path.join(dir, "ball.glb")); return { json: json(new Uint8Array(file)), bytes: file }; })(); const v = said.bufferViews[said.images[0].bufferView]; return bytes.readUInt32BE(28 + bytes.readUInt32LE(12) + v.byteOffset + 16); };
  try {
    const script = 'import { ball, finish } from "flesh";\nexport default finish({ ball: ball(0.2).glaze().stand() }, 0);\n';
    fs.writeFileSync(path.join(dir, "ball.ts"), script);
    const first = flesh("ball.ts", "--web", "--packed");
    assert.equal(first.status, 0, first.stderr);
    assert.match(first.stdout, /for the web: pictures 1024 → 512 pixels wide; left out the bumps of Paint, which hardly show/);
    assert.equal(width(), 512);
    fs.writeFileSync(path.join(dir, "ball.ts"), `${script}export const web = { half: false, bumps: true };\n`);
    const kept = flesh("ball.ts", "--web");
    assert.match(kept.stdout, /for the web: kept the width of all pictures and all bumps, as the script says/);
    assert.equal(width(), 1024);
    assert.doesNotMatch(flesh("ball.ts").stdout, /web/);
    // The name of the tool is in the file, unless it is asked to stay out, and what a script says of the ground is heard.
    assert.ok(fs.readFileSync(path.join(dir, "ball.glb")).includes("flesh"));
    fs.writeFileSync(path.join(dir, "ball.ts"), 'import { ball } from "flesh";\nexport default ball(0.2).up(0.1);\nexport const sunk = 0.1;\n');
    assert.doesNotMatch(flesh("ball.ts", "--unsigned").stdout, /ground/);
    assert.ok(!fs.readFileSync(path.join(dir, "ball.glb")).includes("flesh"));
    assert.match(flesh("ball.glb", "--web").stderr, /this one is finished/);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

test("a smaller file writes only the points that a morph moves, and they come back in their places", () => {
  const face = ball(0.1, 24).morph("wink", ([x, y, z]) => (x > 0.08 ? [x, y * 0.5, z] : [x, y, z])).morph("all", ([x, y, z]) => [x, y + 0.01, z]);
  const part = moving({ face }, { clips: { a: { seconds: 1, face: { 0: {}, 1: { wink: 1 } } } } });
  const file = (meant: Meant) => glb("face", part.parts, part, meant).bytes;
  const [plain, small] = [file({}), file({ web: {} })];
  const targets = (bytes: Uint8Array) => { const j = json(bytes); return j.meshes[0].primitives[0].targets.map((t: { POSITION: number }) => j.accessors[t.POSITION]); };
  assert.ok(targets(plain).every((a: object) => !("sparse" in a)));
  const [wink, all] = targets(small);
  assert.ok(wink.sparse.count > 3 && wink.sparse.count < wink.count / 3 && !("bufferView" in wink) && !("sparse" in all));
  assert.ok(small.length < plain.length * 0.9);
  for (const meant of [{ web: {} }, { packed: true }]) {
    const [a, b] = [read(plain, { clip: 0, at: 1 }), read(file(meant), { clip: 0, at: 1 })].map((x) => (function first(ps: Part[]): Shape { return ps.map((p) => p.shape ?? first(p.parts)).find(Boolean)!; })(x).points) as unknown as [readonly (readonly number[])[], readonly (readonly number[])[]];
    assert.equal(a.length, b.length);
    a.forEach((p, v) => p.forEach((x, k) => assert.ok(Math.abs(x - b[v]![k]!) < 1e-4)));
  }
});

test("opening and writing a packed model keeps a hanging part's morphs in metres", () => {
  const lid = box(1, 0.1, 1).up(2);
  const knob = ball(0.1, 12).up(2.1).follow("lid")
    .morph("tip", ([x, y, z]) => [x, y, z > 0.08 ? z + 0.02 : z])
    .morph("lift", ([x, y, z]) => [x, y + 0.03, z]);
  const model = moving({ lid, knob }, { clips: { open: {
    lid: { 0: {}, 1: { move: [1, 0, 0] } }, knob: { 0: {}, 1: { lift: 1, tip: 1 } },
  } } });
  const packed = glb("box", model.parts, model, { packed: true, web: {} }).bytes;
  const opened = open(packed);
  const again = glb("box", opened.parts, opened).bytes;
  const top = (bytes: Uint8Array) => read(bytes, { clip: 0, at: 1 })[0]!.parts[0]!.shape!.bounds.high;
  assert.deepEqual(top(again), top(packed));
});
