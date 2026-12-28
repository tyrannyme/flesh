// The look of an old console: one small picture with hard pixels, and drawings of it in fog. Run with `node --test tests/psx.test.ts`.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { glb } from "../src/ts/glb.ts";
import { ball, box, psx, rod, tube } from "../src/ts/index.ts";
import { pixelsOf } from "../src/ts/png.ts";
import { coarse } from "../src/ts/picture.ts";
import { partsOf } from "../src/ts/script.ts";
import { load, MATERIAL } from "../src/ts/kernel.ts";
import { materials, type Shape } from "../src/ts/shape.ts";

if (process.env["FLESH_WASM"]) load(new Uint8Array(fs.readFileSync(process.env["FLESH_WASM"])));

const madeOf = (s: Shape) => [...new Set(s.mesh.layers.find((l) => l.id === MATERIAL)!.data)].map((k) => materials[k]!);
const model = () => ({ robe: tube([[0, 0, 0], [0, 0.7, 0], [0, 1.5, 0]], [0.3, 0.2, 0.05], 10).color("#6b3440").cloth(), staff: rod([0.4, 0, 0], [0.4, 1.6, 0], 0.03, 6).color("#8a5a34").wood(), eye: box(0.03, 0.02, 0.02).at(0, 1.3, 0.1).glow("#ffd36a") });

test("a model gets one small picture with hard pixels and few colours, and no other map", () => {
  const made = psx(model(), { size: 64 });
  const bytes = glb("m", partsOf(made, "m")).bytes;
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + view.getUint32(12, true)))) as { images: unknown[]; samplers: { magFilter: number }[]; materials: object[] };
  assert.equal(json.images.length, 1);
  assert.equal(json.samplers.at(-1)!.magFilter, 9728);
  assert.doesNotMatch(JSON.stringify(json.materials), /normalTexture|metallicRoughnessTexture|occlusionTexture|emissiveTexture/);
  assert.ok(bytes.length < 40_000, `${bytes.length} bytes`);
  const { width, each, data } = pixelsOf(madeOf(made.robe)[0]!.image!.png);
  assert.equal(width, 64);
  // Any picture has 37 in 100 of its values so near by chance. Colours have 32 steps, but for the margins between the patches of the picture, which nobody sees.
  const steps = new Set(Array.from({ length: 32 }, (_, k) => Math.round((k * 255) / 31)));
  const own = data.filter((_, k) => each < 4 || k % 4 < 3);
  const near = own.filter((v) => steps.has(v) || steps.has(v - 1) || steps.has(v + 1));
  assert.ok(near.length > own.length * 0.55, `${near.length} of ${own.length}`);
  // The brush leaves many tones.
  assert.ok(new Set(near).size > 12);
  assert.deepEqual(madeOf(made.eye)[0]!.glow, madeOf(model().eye)[0]!.glow);
  assert.ok(Buffer.from(bytes).equals(Buffer.from(glb("m", partsOf(psx(model(), { size: 64 }), "m")).bytes)), "the same bytes twice");
  assert.throws(() => psx(model(), { size: 1024 }), /not one of that time/);
});

test("a painted place knows the long way of the piece it is on", () => {
  const seen = new Set<string>();
  const both = { beam: rod([0, 0, 0], [2, 0, 0], 0.05, 8), post: rod([0, 1, 0], [1, 2, 0], 0.05, 8), lump: ball(0.2, 12).up(3) };
  for (const [name, s] of Object.entries(both)) s.paint((_, here) => { seen.add(`${name} ${here.along.map((x) => Math.abs(x).toFixed(1)).join(" ")}`); }, 64);
  assert.deepEqual([...seen], ["beam 1.0 0.0 0.0", "post 0.7 0.7 0.0", "lump 0.0 1.0 0.0"]);
});

test("--psx draws coarse pixels, and the model in fog", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flesh-"));
  try {
    fs.writeFileSync(path.join(dir, "post.ts"), `import { box, psx } from "flesh";\nexport default psx({ post: box(0.3, 1.6, 0.3).stand().color("#c08040").wood() }, { size: 64 });\n`);
    const { status, stdout, stderr } = spawnSync(process.execPath, [path.join(import.meta.dirname, "../src/ts/main.ts"), "post.ts", "--psx", "#204060,20"], { cwd: dir, encoding: "utf8" });
    assert.equal(status, 0, stdout + stderr);
    assert.match(stdout, /post-fog\.png {2}in fog, seen from 2\.4, 5\.6, 10 m/);
    const { width, each, data } = pixelsOf(new Uint8Array(fs.readFileSync(path.join(dir, "post.png"))));
    const at = (x: number, y: number) => [0, 1, 2].map((c) => data[(y * width + x) * each + c]!);
    for (const [x, y] of [[240, 240], [231, 300], [0, 0]] as const) assert.deepEqual(at(x, y), at(x + 2, y + 2));
    // Behind the model is the fog alone.
    const [r, g, b] = at(3, 3);
    assert.ok(Math.abs(r! - 0x20) < 10 && Math.abs(g! - 0x40) < 10 && Math.abs(b! - 0x60) < 10, `${at(3, 3)}`);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

test("fog takes a distance in metres, including fractions", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flesh-"));
  try {
    fs.writeFileSync(path.join(dir, "coin.ts"), 'import { ball } from "flesh";\nexport default ball(0.01).stand();\n');
    const draw = (fog: string) => spawnSync(process.execPath, [path.join(import.meta.dirname, "../src/ts/main.ts"), "coin.ts", "--psx", fog], { cwd: dir, encoding: "utf8" });
    assert.match(draw("#204060,3.5").stdout, /seen from 0.42, 0.98, 1.75 m/);
    for (const fog of ["#204060,0", "#204060,x", "#20406"]) assert.match(draw(fog).stderr, /--psx.*metres/);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

test("a short last block samples the edge of the picture and keeps its dither", () => {
  const rgb = new Uint8Array(4 * 4 * 3);
  rgb.set([255, 0, 0], 15);
  rgb.set([0, 255, 0], 21);
  rgb.set([0, 0, 255], 39);
  rgb.set([255, 255, 255], 45);
  const out = coarse({ width: 4, height: 4, rgb }, "#000000", 3, 0.5);
  const row = [123, 0, 0, 123, 0, 0, 123, 0, 0, 0, 131, 0];
  assert.deepEqual([...out.rgb], [...row, ...row, ...row, 0, 0, 131, 0, 0, 131, 0, 0, 131, 123, 123, 123]);
});
