import assert from "node:assert/strict";
import test from "node:test";
import { binary, glb } from "../src/ts/glb.ts";
import { material, model, moving, prepareGlb, Shape } from "../src/ts/index.ts";
import { COLOR, MATERIAL, UV } from "../src/ts/kernel.ts";
import { store, type Material } from "../src/ts/shape.ts";
import { facts } from "../src/ts/facts.ts";
import { picture } from "../src/ts/picture.ts";
import { png, unpng } from "../src/ts/png.ts";
import { open, opened, read, surfaces } from "../src/ts/read.ts";

const pixels = Uint8Array.of(255, 255, 255, 0, 255, 255, 255, 255);
const sheet = (m: Material, color = [1, 1, 1, 1]) => new Shape({
  co: Float64Array.of(-1,-1,0, 1,-1,0, 1,1,0, -1,1,0),
  starts: Int32Array.of(0, 4), corners: Int32Array.of(0, 1, 2, 3),
  layers: [
    { id: MATERIAL, on: 1, width: 1, mixes: false, data: Float64Array.of(store(m)) },
    { id: UV, on: 2, width: 2, mixes: true, data: Float64Array.of(0,0, 1,0, 1,1, 0,1) },
    { id: COLOR, on: 2, width: 4, mixes: true, data: Float64Array.from(Array(4).fill(color).flat()) },
  ],
});
const write = (shape: Shape) => glb("flag", [{ name: "flag", shape, parts: [] }]).bytes;
const see = (file: Uint8Array) => picture(read(file), { size: 64, bare: true, ground: "#000000", cameras: [{ at: [0,0,10], to: [0,0,0], wide: 0.4 }] }).rgb;
const pixel = (rgb: Uint8Array, x: number) => [...rgb.slice((32 * 64 + x) * 3, (32 * 64 + x + 1) * 3)];
const rewrite = (file: Uint8Array, change: (json: any) => void) => {
  const { json, data } = opened(file);
  change(json);
  return binary(json, [data], data.length);
};

test("one decoder call for a shared image, then the same colours and alpha in pictures, measurements and edits", () => {
  const compressed = Uint8Array.of(1, 2, 3, 4, 5);
  const image = { name: "flag", png: compressed, hard: true };
  const original = write(sheet({ ...material("flag", "#ff0", { image, unlit: true }), pane: true, glass: 0.5 }, [0, 1, 1, 0.5]));
  for (const mime of ["image/jpeg", "image/webp"]) {
    const file = rewrite(original, (json) => {
      json.images[0].mimeType = mime;
      json.images.push({ ...json.images[0] });
      if (mime === "image/webp") {
        json.textures[0] = { sampler: 1, extensions: { EXT_texture_webp: { source: 1 } } };
        json.extensionsRequired = ["EXT_texture_webp"];
        json.extensionsUsed.push("EXT_texture_webp");
      }
    });
    const copy = file.slice();
    assert.throws(() => prepareGlb(file), /flag.*decode/);
    assert.throws(() => prepareGlb(file, { decode: () => ({ width: 1, height: 1, pixels }) }), /flag.*RGBA8/);
    let calls = 0;
    const ready = prepareGlb(file, { decode(bytes, mimeType) {
      calls++;
      assert.equal(mimeType, mime);
      assert.deepEqual(bytes, compressed);
      bytes.fill(0);
      return { width: 2, height: 1, pixels };
    } });
    assert.equal(calls, 1);
    assert.equal(model(file, { decode: () => ({ width: 2, height: 1, pixels }) }).flag!.measure().faces, 2);
    assert.deepEqual(file, copy);
    assert.equal(prepareGlb(ready), ready);
    const { json, bytes } = surfaces(ready);
    assert.equal(json.extensionsRequired, undefined);
    assert.deepEqual(json.extensionsUsed, ["KHR_materials_unlit"]);
    assert.equal(json.textures[0].source, mime === "image/webp" ? 1 : 0);
    assert.equal(json.images[0].mimeType, "image/png");
    assert.deepEqual(unpng(bytes(json.images[0].bufferView)).rgba, pixels);
    assert.equal(facts(ready).cutouts?.[0]?.hidden, 0.5);
    const rgb = see(ready);
    assert.deepEqual(pixel(rgb, 24), [0, 0, 0]);
    const [r, g, b] = pixel(rgb, 40);
    assert.ok(r === 0 && g! > 50 && g! < 70 && b === 0, String([r,g,b]));
    assert.deepEqual(see(write(model(ready).flag!)), rgb);
  }
});

test("independent transformed maps survive a mesh edit and a fresh export", () => {
  const image = { name: "stripe", png: png({ width: 2, height: 1, rgb: Uint8Array.of(255,0,0, 0,0,255) }), hard: true };
  const bumps = { name: "normal", png: png({ width: 1, height: 1, rgb: Uint8Array.of(230,128,206) }) };
  const original = write(sheet(material("flag", "#fff", { image, bumps })));
  assert.equal(prepareGlb(original), original);
  const file = rewrite(original, (json) => {
    const m = json.materials[0];
    json.extensionsUsed = json.extensionsRequired = ["KHR_texture_transform"];
    const attributes = json.meshes[0].primitives[0].attributes;
    attributes.TEXCOORD_1 = attributes.TEXCOORD_0;
    m.pbrMetallicRoughness.baseColorTexture.extensions = { KHR_texture_transform: { offset: [0.5, 0], texCoord: 1 } };
    m.normalTexture.extensions = { KHR_texture_transform: { rotation: Math.PI / 2, scale: [1, 2] } };
    m.normalTexture.scale = 0.8;
    json.nodes[0].extras = { flag: 7 };
  });
  const ready = prepareGlb(file);
  assert.deepEqual(prepareGlb(file), ready);
  assert.equal(prepareGlb(ready), ready);
  assert.deepEqual(see(file), see(ready));
  assert.deepEqual(surfaces(file).objects, surfaces(ready).objects);
  assert.ok(pixel(see(ready), 24)[2]! > 100);
  const edited = model(file);
  const edit = moving(edited, { parts: { flag: edited.flag!.up(0) } });
  const changed = glb("flag", edit.parts, edit).bytes;
  assert.deepEqual(opened(changed).json.nodes[0].extras, { flag: 7 });
  for (const next of [ready, changed, glb("flag", open(ready).parts).bytes]) {
    const { json } = opened(next);
    assert.ok(!JSON.stringify(json).includes("KHR_texture_transform"));
    assert.equal(json.materials[0].normalTexture.texCoord, 1);
    assert.equal(json.materials[0].normalTexture.scale, 0.8);
    assert.deepEqual(see(next), see(file));
  }
});

test("a blend without a picture takes alpha from its corners, an opaque face ignores it", () => {
  const face = sheet(material("flag", "#fff", { unlit: true }), [1, 0, 0, 0]);
  const opaque = write(face);
  const blend = rewrite(opaque, (json) => { json.materials[0].alphaMode = "BLEND"; });
  assert.ok(pixel(see(opaque), 32)[0]! > 200);
  assert.deepEqual(pixel(see(blend), 32), [0, 0, 0]);
});

test("transformed colours and opacity use the same sampler at the edge", () => {
  const image = { name: "flag", png: png({ width: 2, height: 1, rgb: pixels }), hard: true };
  const source = write(sheet({ ...material("flag", "#0f0", { image, unlit: true }), pane: true }));
  for (const [wrapS, left, right] of [[10497, false, true], [33071, true, true], [33648, true, false]] as const) {
    const file = rewrite(source, (json) => {
      json.samplers[json.textures[0].sampler].wrapS = wrapS;
      json.materials[0].pbrMetallicRoughness.baseColorTexture.extensions = { KHR_texture_transform: { offset: [1, 0] } };
    });
    const rgb = see(prepareGlb(file));
    assert.equal(pixel(rgb, 24)[1]! > 200, left);
    assert.equal(pixel(rgb, 40)[1]! > 200, right);
  }
  const inline = rewrite(source, (json) => {
    json.images[0] = { uri: `data:image/png;base64,${Buffer.from(image.png).toString("base64")}` };
  });
  assert.deepEqual(see(prepareGlb(inline)), see(source));
  assert.equal(opened(prepareGlb(inline)).json.images[0].uri, undefined);
});

test("retouch replaces a buckle mark from clean leather without repacking the imported atlas", () => {
  const width = 20, height = 8;
  const clean = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++)
    clean.set([121 + x % 5, 75 + y, 31 + x % 5, 160 + y], 4 * (y * width + x));
  const marked = clean.slice();
  for (let y = 2; y < 6; y++) for (let x = 8; x < 12; x++) marked[(y * width + x) * 4]! -= 9;
  const image = { name: "leather", hard: true, png: png({ width, height, rgb: marked }) };
  const source = model(write(sheet(material("strap", "#dfb", { image, bumps: image })))).flag!.pivot(1, 2, 3);
  const before = source.materials[0]!;
  assert.equal(source.retouch((_, { color }) => color), source);
  const fixed = source.retouch(([u, v], { at, material, width, height }) => {
    assert.equal(material.name, "strap");
    assert.equal(width, 20);
    assert.equal(height, 8);
    if (u > 0.4 && u < 0.6 && v > 0.25 && v < 0.75) return at(u - 0.25, v);
  });
  assert.deepEqual(fixed.origin, source.origin);
  assert.equal(fixed.mesh.co, source.mesh.co);
  assert.equal(fixed.mesh.layers.find(l => l.id === UV), source.mesh.layers.find(l => l.id === UV));
  assert.equal(fixed.materials[0]!.bumps, before.bumps);
  assert.deepEqual(unpng(before.image!.png).rgba, marked);
  const back = model(write(fixed)).flag!.materials[0]!;
  assert.deepEqual(unpng(back.image!.png).rgba, clean);
  assert.deepEqual(unpng(back.bumps!.png).rgba, marked);
  assert.deepEqual(back.base, before.base);
  assert.equal(back.image!.hard, true);
});

test("retouch samples the old pixels from bottom left, even when painting over the source", () => {
  const bytes = Uint8Array.of(5, 6, 7, 15, 16, 17, 25, 26, 27, 35, 36, 37);
  const image = { name: "cloth", png: png({ width: 2, height: 2, rgb: bytes }) };
  const flag = sheet(material("flag", "#fff", { image }));
  const copy = flag.retouch(([u, v], { at }) => v < .5 ? at(1 - u, v) : undefined);
  assert.deepEqual(unpng(copy.materials[0]!.image!.png).rgba,
    Uint8Array.of(5, 6, 7, 255, 15, 16, 17, 255, 35, 36, 37, 255, 25, 26, 27, 255));
  assert.throws(() => flag.retouch((_, { at }) => at(2, 1)), /flag.*at\(u, v\)/);
  assert.throws(() => sheet(material("plain")).retouch(() => "#abc"), /no colour picture/);
});
