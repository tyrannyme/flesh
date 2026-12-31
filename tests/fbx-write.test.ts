import { inflateSync } from "node:zlib";
import assert from "node:assert/strict";
import { test } from "node:test";
import { writeFbx } from "../src/ts/fbx/write/index.ts";
import { glb } from "../src/ts/glb.ts";
import { MORPH, WEIGHT } from "../src/ts/kernel.ts";
import { png, unpng } from "../src/ts/png.ts";
import { box, Shape } from "../src/ts/shape.ts";

/** A GLB holding this manifest and binary chunk. */
function writeGlb(document: unknown, binary?: Uint8Array): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(document));
  const jsonLength = Math.ceil(json.length / 4) * 4;
  const binaryLength = binary ? Math.ceil(binary.length / 4) * 4 : 0;
  const total = 12 + 8 + jsonLength + (binary ? 8 + binaryLength : 0);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  out.set(json, 20);
  out.fill(0x20, 20 + json.length, 20 + jsonLength);
  if (binary) {
    view.setUint32(20 + jsonLength, binaryLength, true);
    view.setUint32(24 + jsonLength, 0x004e4942, true);
    out.set(binary, 28 + jsonLength);
  }
  return out;
}

const close = (a: number, b: number) =>
  assert.ok(Math.abs(a - b) < 0.00002, `${a} should be near ${b}`);

function triangle() {
  const chunks: Buffer[] = [],
    bufferViews: object[] = [],
    accessors: object[] = [];
  const view = (data: ArrayBufferView) => {
    const buffer = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    bufferViews.push({
      buffer: 0,
      byteOffset: Buffer.concat(chunks).length,
      byteLength: buffer.length,
    });
    chunks.push(buffer, Buffer.alloc(-buffer.length & 3));
    return bufferViews.length - 1;
  };
  const add = (type: string, count: number, values: number[], extra = {}) =>
    accessors.push({
      type,
      count,
      componentType: 5126,
      bufferView: view(Float32Array.from(values)),
      ...extra,
    }) - 1;
  const positions =
    accessors.push({
      type: "VEC3",
      count: 3,
      componentType: 5122,
      normalized: true,
      sparse: {
        count: 2,
        indices: { componentType: 5121, bufferView: view(new Uint8Array([1, 2])) },
        values: { bufferView: view(new Int16Array([32767, 0, 0, 0, 32767, 0])) },
      },
    }) - 1;
  const attributes = {
    POSITION: positions,
    NORMAL: add("VEC3", 3, [0, 0, 1, 0, 0, 1, 0, 0, 1]),
    COLOR_0: add("VEC3", 3, [0.25, 0, 1, 0, 1, 0, 1, 0, 0]),
    TEXCOORD_0: add("VEC2", 3, [0, 0, 1, 0, 0, 1]),
  };
  const indices =
    accessors.push({
      type: "SCALAR",
      count: 3,
      componentType: 5125,
      bufferView: view(new Uint32Array([0, 1, 2])),
    }) - 1;
  const primitive = { attributes, indices, material: 0 };
  const input = add("SCALAR", 2, [0, 1], { min: [0], max: [1] });
  const make = (options = {}) => {
    const binary = Buffer.concat(chunks);
    return writeGlb(
      {
        asset: { version: "2.0" },
        extensionsRequired: ["KHR_mesh_quantization"],
        buffers: [{ byteLength: binary.length }],
        bufferViews,
        accessors,
        materials: [
          { name: "Blue", pbrMetallicRoughness: { baseColorFactor: [0, 0, 1, 1] } },
          { name: "Red" },
        ],
        scenes: [{ nodes: [0] }],
        nodes: [{ name: "Panel", mesh: 0 }],
        meshes: [{ primitives: [primitive] }],
        ...options,
      },
      binary,
    );
  };
  return { input, add, make, primitive };
}

// Read records by their absolute end offsets. Check the stored numbers independently
// of the writer and without a renderer or a model loader.
function inspect(bytes: Uint8Array) {
  const fbx = Buffer.from(bytes);
  assert.equal(fbx.subarray(0, 18).toString(), "Kaydara FBX Binary");
  assert.equal(fbx.readUInt32LE(23), 7400);
  const fields = new Map<string, Buffer[]>();
  function records(at: number, end: number) {
    while (at < end) {
      const next = fbx.readUInt32LE(at);
      if (!next) return at + 13;
      const size = fbx.readUInt32LE(at + 8);
      const start = at + 13 + fbx[at + 12]!;
      const name = fbx.toString("utf8", at + 13, start);
      assert.ok(start + size <= next && next <= end);
      if (!fields.has(name)) fields.set(name, []);
      fields.get(name)!.push(fbx.subarray(start, start + size));
      assert.equal(records(start + size, next), next);
      at = next;
    }
    return at;
  }
  records(27, bytes.length);
  function array(name: string, index = 0) {
    const value = fields.get(name)![index]!;
    const tag = value.toString("ascii", 0, 1);
    const packed = value.readUInt32LE(5);
    assert.ok(packed === 0 || packed === 1);
    assert.equal(value.readUInt32LE(9), value.length - 13);
    const numbers = packed ? inflateSync(value.subarray(13)) : value.subarray(13);
    const length = value.readUInt32LE(1);
    assert.equal(numbers.length, length * (tag === "d" || tag === "l" ? 8 : 4));
    // Packing must never make an array larger.
    if (packed) assert.ok(value.length - 13 < numbers.length);
    return Array.from({ length }, (_, i) =>
      tag === "d" ? numbers.readDoubleLE(8 * i) :
      tag === "l" ? Number(numbers.readBigInt64LE(8 * i)) / 46186158000 :
      tag === "i" ? numbers.readInt32LE(4 * i) : numbers.readFloatLE(4 * i));
  }
  return { fbx, fields, array };
}

test("shared data leaves no stray vertices, colours, weights or morph points", () => {
  const { make, primitive, add } = triangle();
  const attributes = {
    POSITION: add("VEC3", 4, [0, 0, 0, 99, 99, 99, 1, 0, 0, 0, 1, 0]),
    TEXCOORD_0: add("VEC2", 4, [0, 0, 99, 99, 1, 0, 0, 1]),
    COLOR_0: add("VEC3", 4, [1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1]),
    JOINTS_0: add("VEC4", 4, Array(16).fill(0)),
    WEIGHTS_0: add("VEC4", 4, [0.25, 0.75, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
  };
  const indices = add("SCALAR", 3, [3, 0, 2]);
  const targets = [{ POSITION: attributes.POSITION }];
  const { array } = inspect(writeFbx(make({
    nodes: [{ mesh: 0, skin: 0, children: [1] }, { name: "Joint" }], skins: [{ joints: [1] }],
    meshes: [{ primitives: [{ ...primitive, attributes, indices, targets }] }],
  })).bytes);
  assert.deepEqual(array("PolygonVertexIndex"), [2, 0, -2]);
  assert.deepEqual(array("Vertices"), [0, 0, 0, 1, 0, 0, 0, 1, 0]);
  assert.deepEqual(array("UV"), [0, 1, 1, 1, 0, 0]);
  assert.equal(array("Colors").length, 12);
  assert.deepEqual(array("Indexes"), [0, 1, 2]);
  assert.deepEqual(array("Indexes", 1), [0, 1, 2]);
  assert.deepEqual(array("Weights"), [1, 1, 1]);
  assert.deepEqual(array("Vertices", 1), array("Vertices"));
});

test("collapsed triangles and primitives without normals stay out of smooth groups", () => {
  const { make, primitive, add } = triangle();
  const { POSITION } = primitive.attributes;
  const collapsed = add("VEC3", 3, [0, 0, 0, 1, 0, 0, 1, 1e-12, 0]);
  const primitives = [
    primitive,
    { attributes: { POSITION } },
    { attributes: { ...primitive.attributes, POSITION: collapsed } },
  ];
  const { array } = inspect(writeFbx(make({ meshes: [{ primitives }] })).bytes);
  assert.deepEqual(array("Smoothing"), [1, 0, 0]);
  assert.equal(array("Vertices").length, 27);
});

test("binary FBX keeps the pivot, instances, primitive slots, colour, normals and UVs", () => {
  const { make, primitive } = triangle();
  const glb = make({
    nodes: [
      { name: "Hinge", translation: [1, 0, 0], children: [1, 2] },
      { name: "Leaf", mesh: 0, scale: [-1, 1, 1] },
      { name: "Leaf", mesh: 0, translation: [3, 0, 0] },
    ],
    meshes: [{ primitives: [primitive, { ...primitive, material: 1 }] }],
  });
  const { bytes } = writeFbx(glb);
  assert.deepEqual(writeFbx(glb).bytes, bytes);
  const { fbx, array, fields } = inspect(bytes);
  assert.deepEqual(fields.get("FileId"), [Buffer.from("521000000028b32aebb624ccc2bfc8b02aa92bfcf1", "hex")]);
  assert.equal(fields.get("CreationTime")![0]!.toString("ascii", 5), "1970-01-01 10:00:00:000");
  close(inspect(writeFbx(glb, { vertexColors: "linear" }).bytes).array("Colors")[0]!, 0.25);
  assert.ok(fbx.includes("Hinge\0\x01Model"));
  assert.equal(fields.get("Model")!.filter((v) => v.includes("Leaf\0\x01Model")).length, 2);
  assert.deepEqual(fields.get("Material")!.map((v) => v.includes("Blue") ? "Blue" : "Red"), ["Blue", "Red"]);
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(array("Materials", i), [0, 1]);
    assert.deepEqual(array("PolygonVertexIndex", i), [0, 1, -3, 3, 4, -6]);
    assert.deepEqual(array("Vertices", i).slice(0, 9), [0, 0, 0, 1, 0, 0, 0, 1, 0]);
    close(array("Normals", i)[2]!, 1);
    close(array("Colors", i)[0]!, 0.537099);
    close(array("UV", i)[5]!, 0);
  }
  const transforms = fields.get("P")!.filter((v) => v.includes("Lcl Translation"));
  assert.deepEqual(transforms.map((v) => v.readDoubleLE(v.length - 26)), [1, 0, 3]);
});

test("STEP holds to the key, cubic tangents bend a path and a take records the loop", () => {
  const { input, add, make } = triangle();
  const animation = (name: string, output: number, interpolation: string) => ({
    name,
    extras: { loop: true },
    channels: [{ sampler: 0, target: { node: 0, path: "translation" } }],
    samplers: [{ input, output, interpolation }],
  });
  const source = make({
    animations: [
      animation("snap", add("VEC3", 2, [0, 0, 0, 1, 0, 0]), "STEP"),
      animation(
        "bounce",
        add("VEC3", 6, [0, 0, 0, 0, 0, 0, 4, 0, 0, -4, 0, 0, 0, 0, 0, 0, 0, 0]),
        "CUBICSPLINE",
      ),
    ],
  });
  const { bytes, clips } = writeFbx(source);
  assert.deepEqual(clips, ["bounce", "snap"]);
  const one = writeFbx(source, { clip: "bounce" });
  assert.deepEqual(one.clips, ["bounce"]);
  assert.equal(inspect(one.bytes).fields.get("AnimationStack")!.length, 1);
  assert.throws(() => writeFbx(source, { clip: "wrong" }), /snap, bounce/);
  const { fbx, array } = inspect(bytes);
  assert.ok(fbx.includes("loop"));
  const times = array("KeyTime");
  assert.ok(times[1]! > 0.999 && (1 - times[1]!) * 24 > 0.01);
  assert.deepEqual(array("KeyValueFloat"), [0, 0, 1]);
  assert.deepEqual(array("KeyAttrFlags"), [2]);
  const bounce = array("KeyValueFloat", 3);
  assert.ok(bounce.length > 3);
  array("KeyTime", 3).forEach((t, k) => close(bounce[k]!, 4 * t * (1 - t)));
});

test("a 1.2-second take ends on a whole frame in the declared FBX time mode", () => {
  const { add, make } = triangle();
  const input = add("SCALAR", 2, [0, 1.2]);
  const output = add("VEC3", 2, [0, 0, 0, 1, 0, 0]);
  const source = make({ animations: [{
    name: "slide", channels: [{ sampler: 0, target: { node: 0, path: "translation" } }],
    samplers: [{ input, output }],
  }] });
  const { fields } = inspect(writeFbx(source).bytes);
  const mode = fields.get("P")!.find((p) => p.includes("TimeMode"))!;
  assert.equal(mode.readInt32LE(mode.length - 4), 6); // 30 fps
});

test("a scaled joint keeps the inverse bind even when its resting pose differs", () => {
  const { add, primitive, make } = triangle();
  const attributes = {
    ...primitive.attributes,
    JOINTS_0: add("VEC4", 3, Array(12).fill(0)),
    WEIGHTS_0: add("VEC4", 3, [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
  };
  const inverseBindMatrices = add("MAT4", 1, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -1, 0, 0, 1]);
  const glb = make({
    nodes: [
      { name: "Parent", children: [1, 2] },
      { name: "Joint", translation: [3, 0, 0], scale: [2, 1, 1] },
      { name: "Panel", mesh: 0, skin: 0 },
    ],
    skins: [{ joints: [1], inverseBindMatrices }],
    meshes: [{ primitives: [{ ...primitive, attributes }] }],
  });
  const { array } = inspect(writeFbx(glb).bytes);
  assert.deepEqual(array("Indexes"), [0, 1, 2]);
  assert.deepEqual(array("Weights"), [1, 1, 1]);
  close(array("Transform")[12]!, -1);
  close(array("TransformLink")[12]!, 1);
});

test("two parts with the same name can turn independently through half a circle", () => {
  const { input, add, make } = triangle();
  const output = add("VEC4", 2, [0, 0, 0, 1, 0, 0, 1, 0]);
  const { bytes } = writeFbx(
    make({
      nodes: [
        { name: "Pair", children: [1, 2] },
        { name: "Dial", mesh: 0 },
        { name: "Dial", mesh: 0 },
      ],
      animations: [
        {
          name: "Turn",
          samplers: [{ input, output }],
          channels: [{ sampler: 0, target: { node: 2, path: "rotation" } }],
        },
      ],
    }),
  );
  const { fbx, array } = inspect(bytes);
  assert.ok(fbx.includes("Dial_2\0"));
  const z = array("KeyValueFloat", 2);
  close(z[0]!, 0);
  close(z.at(-1)!, 180);
});

test("rapid multi-axis turns leave enough space for the original keys on import", () => {
  const { add, make } = triangle();
  const input = add("SCALAR", 3, [0, 1 / 24, 2 / 24]);
  const output = add("VEC4", 3, [0, 0, 0, 1, 0.5, 0.5, 0.5, 0.5, 0, 0, 0, 1]);
  const { bytes } = writeFbx(
    make({
      animations: [
        {
          name: "Swing",
          samplers: [{ input, output }],
          channels: [{ sampler: 0, target: { node: 0, path: "rotation" } }],
        },
      ],
    }),
  );
  const { array } = inspect(bytes);
  const times = array("KeyTime");
  assert.ok(times.some((v) => Math.fround(v) === Math.fround(1 / 24)));
  for (let i = 1; i < times.length; i++) assert.ok((times[i]! - times[i - 1]!) * 24 > 0.01);
});

test("packed and ordinary skins put their bind, points and morph deltas in metres", () => {
  const bare = box(1, 2, 1).up(1);
  const y = [...bare.mesh.co].filter((_, i) => i % 3 === 1);
  const shape = new Shape({ ...bare.mesh, layers: [
    ...bare.mesh.layers,
    { id: WEIGHT, on: 0, width: 1, mixes: true, data: new Float64Array(y.length).fill(1) },
    { id: MORPH, on: 0, width: 3, mixes: true, data: Float64Array.from(y.flatMap((v) => [0, v / 4, 0])) },
  ] });
  for (const packed of [false, true]) {
    const source = glb("arm", [
      { name: "joint", place: { at: [0, 0.5, 0] }, parts: [{ name: "grip", place: { at: [0, 1, 0] }, parts: [] }] },
      { name: "body", shape, parts: [], morphs: ["grow"], skeleton: "arm" },
    ], {
      skeletons: [{ name: "arm", bones: ["joint"] }],
      clips: [{ name: "extend", tracks: [{ part: "body", what: "morphs", times: [0, 1], values: [0, 1] }] }],
    }, { packed });
    const { bytes, clips } = writeFbx(source.bytes);
    const { fbx, array } = inspect(bytes);
    assert.deepEqual(clips, ["extend"]);
    assert.ok(fbx.includes("grip\0\x01Model") && fbx.includes("grow\0\x01SubDeformer"));
    close(array("Transform")[13]!, -0.5);
    close(array("TransformLink")[13]!, 0.5);
    close(Math.max(...array("Vertices")), 2);
    close(Math.max(...array("Vertices", 1)), 0.5);
    assert.deepEqual(array("KeyValueFloat"), [0, 100]);
  }
});

test("embed the chosen maps, tint in linear space and name maps left out", () => {
  const { make } = triangle();
  const pixels = Uint8Array.of(255, 0, 0, 255);
  const data = png({ width: 1, height: 1, rgb: pixels });
  const source = make({
    textures: [{ source: 0 }, { source: 1 }],
    images: [{ uri: "data:image/png;base64," + Buffer.from(data).toString("base64") }, { uri: "textures/glow.png" }],
    materials: [{
      name: "Iron",
      pbrMetallicRoughness: {
        baseColorFactor: [0.25, 1, 1, 1], baseColorTexture: { index: 0 }, metallicRoughnessTexture: { index: 0 },
      },
      normalTexture: { index: 0, texCoord: 1 }, emissiveTexture: { index: 1 },
    }],
  });
  const { bytes, missingTextures, leftOut } = writeFbx(source);
  assert.deepEqual(missingTextures, ["glow.png"]);
  assert.deepEqual(leftOut, ["Iron: Normal, on other UVs than its colour", "Iron: metallic, roughness"]);
  const { fields, fbx } = inspect(bytes);
  assert.ok(fbx.includes("image-1.png") && !fbx.includes("textures/"));
  const image = unpng(fields.get("Content")![0]!.subarray(5));
  assert.deepEqual([...image.rgba], [137, 0, 0, 255]);
});

test("JPEG passes through, other formats can use the caller's RGBA decoder", () => {
  const { make } = triangle();
  const texture = (mime: string, bytes: number[]) => make({
    textures: [{ source: 0 }],
    images: [{ name: "paint", uri: "data:" + mime + ";base64," + Buffer.from(bytes).toString("base64") }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
  });
  const jpeg = [255, 216, 255, 217];
  const copied = writeFbx(texture("image/jpeg", jpeg), { decode: () => assert.fail("unexpected decode") });
  assert.deepEqual([...inspect(copied.bytes).fields.get("Content")![0]!.subarray(5)], jpeg);
  const source = texture("image/webp", [82, 73, 70, 70]);
  assert.deepEqual(writeFbx(source).missingTextures, ["paint"]);
  const pixels = Uint8Array.of(13, 42, 56, 255);
  const decoded = writeFbx(source, { decode: (raw, mime) => {
    assert.equal(mime, "image/webp");
    assert.deepEqual([...raw], [82, 73, 70, 70]);
    return { width: 1, height: 1, pixels };
  } });
  assert.deepEqual(decoded.missingTextures, []);
  assert.deepEqual([...unpng(inspect(decoded.bytes).fields.get("Content")![0]!.subarray(5)).rgba], [...pixels]);
});

test("an invalid track names the take, part and missing target", () => {
  const { make, input } = triangle();
  const source = make({ animations: [{
    name: "slide", samplers: [{ input, output: input }], channels: [{ sampler: 0, target: { node: 0, path: "weights" } }],
  }] });
  assert.throws(() => writeFbx(source), /slide, Panel weights: The mesh has no morph targets/);
});
