import assert from "node:assert/strict";
import test from "node:test";
import { box, material, Shape } from "../src/ts/index.ts";
import { glb } from "../src/ts/glb.ts";
import { UV } from "../src/ts/kernel.ts";
import { png } from "../src/ts/png.ts";
import { open } from "../src/ts/read.ts";

test("a file whose picture uses the second set of UVs is read with that set", () => {
  const image = { name: "red", png: png({ width: 1, height: 1, rgb: Uint8Array.of(255, 0, 0) }) };
  const { mesh } = box(1, 1, 1).of(material("red", "#ffffff", { image }));
  const data = Float64Array.from({ length: mesh.corners.length * 2 }, (_, k) => k / 64);
  const shape = new Shape({ ...mesh, layers: [...mesh.layers, { id: UV, on: 2, width: 2, mixes: true, data }] });
  const { bytes } = glb("box", [{ name: "box", shape, parts: [] }], { skeletons: [], clips: [] });
  const uvs = (file: Uint8Array) => open(file).parts[0]!.shape!.mesh.layers.find((l) => l.id === UV)?.data;
  const wanted = uvs(bytes);
  assert.ok(wanted?.length);
  // The same file with something else in the first set.
  const size = Buffer.from(bytes).readUInt32LE(12);
  const json = JSON.parse(Buffer.from(bytes.subarray(20, 20 + size)).toString());
  const { attributes } = json.meshes[0].primitives[0];
  attributes.TEXCOORD_1 = attributes.TEXCOORD_0;
  json.accessors.push({ ...json.accessors[attributes.TEXCOORD_0], type: "VEC2", bufferView: json.accessors[attributes.POSITION].bufferView });
  attributes.TEXCOORD_0 = json.accessors.length - 1;
  json.materials[0].pbrMetallicRoughness.baseColorTexture.texCoord = 1;
  let text = JSON.stringify(json);
  text += " ".repeat(-text.length & 3);
  const head = Buffer.alloc(20);
  bytes.subarray(0, 20).forEach((x, k) => (head[k] = x));
  head.writeUInt32LE(text.length, 12);
  const file = Buffer.concat([head, Buffer.from(text), bytes.subarray(20 + size)]);
  file.writeUInt32LE(file.length, 8);
  assert.deepEqual(uvs(new Uint8Array(file)), wanted);
});

test("glass whose clear places are in its picture stays glass when a file is read and written again", () => {
  const image = { name: "pane", png: png({ width: 2, height: 1, rgb: Uint8Array.of(90, 200, 255, 0, 90, 200, 255, 128) }) };
  const shape = box(1, 1, 1).of({ ...material("pane", "#ffffff", { image }), pane: true });
  const once = glb("box", [{ name: "box", shape, parts: [] }], { skeletons: [], clips: [] }).bytes;
  const again = glb("box", open(once).parts, { skeletons: [], clips: [] }).bytes;
  for (const bytes of [once, again]) assert.match(Buffer.from(bytes.subarray(20, 20 + Buffer.from(bytes).readUInt32LE(12))).toString(), /"alphaMode":"BLEND"/);
});
