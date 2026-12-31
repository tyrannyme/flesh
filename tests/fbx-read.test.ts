import assert from "node:assert/strict";
import { test } from "node:test";
import { deflateSync } from "node:zlib";
import { readFbx as tree } from "../src/ts/fbx/read/fbx-tree.ts";
import { readFbx, type FbxOptions } from "../src/ts/fbx/read/index.ts";
import { png, unpng } from "../src/ts/png.ts";
import { opened, read } from "../src/ts/read.ts";

function binary(version: number, big: boolean, count = 3) {
  const bytes = Buffer.alloc(1024);
  bytes.write("Kaydara FBX Binary  \0\x1a");
  bytes[22] = Number(big);
  const view = new DataView(bytes.buffer);
  let at = 23;
  const u32 = (n: number) => {
    view.setUint32(at, n, !big);
    at += 4;
  };
  u32(version);
  const width = version >= 7500 ? 8 : 4;
  function node(name: string, body: () => void, properties = 0, children?: () => void) {
    const start = at;
    at += width * 3;
    bytes[at++] = name.length;
    at += bytes.write(name, at);
    const begin = at;
    body();
    const length = properties ? at - begin : 0;
    children?.();
    [at, properties, length].forEach((n, i) => {
      if (width === 8) view.setBigUint64(start + i * width, BigInt(n), !big);
      else view.setUint32(start + i * width, n, !big);
    });
  }
  const end = () => {
    at += 3 * width + 1;
  };
  node("Objects", () => {
    node(
      "Model",
      () => {
        bytes[at++] = 76;
        view.setBigInt64(at, 9007199254740993n, !big);
        at += 8;
      },
      1,
      () => {
        node("Vertices", () => {
          bytes[at++] = 102; // f, raw float array
          u32(9);
          u32(0);
          u32(36);
          for (const v of [0, 0, 0, 100, 0, 0, 0, 100, 0]) {
            view.setFloat32(at, v, !big);
            at += 4;
          }
        }, 1);
        node("PolygonVertexIndex", () => {
          const array = Buffer.alloc(12);
          const data = new DataView(array.buffer);
          data.setInt32(4, 1, !big);
          data.setInt32(8, -3, !big);
          const compressed = deflateSync(array);
          bytes[at++] = 105; // i, compressed int array
          u32(3);
          u32(1);
          u32(compressed.length);
          at += compressed.copy(bytes, at);
        }, 1);
        end();
      },
    );
    node(
      "Data",
      () => {
        const array = Buffer.alloc(12);
        new DataView(array.buffer).setInt32(8, 42, !big);
        const compressed = deflateSync(array);
        bytes[at++] = 105;
        u32(count);
        u32(1);
        u32(compressed.length);
        at += compressed.copy(bytes, at);
      },
      1,
    );
    end();
  });
  end();
  return bytes.subarray(0, at);
}
test("FBX record widths, byte orders, exact object IDs and bounded compressed arrays", () => {
  for (const version of [6100, 7400, 7500, 7700])
    for (const big of [false, true]) {
      const bytes = binary(version, big);
      const scene = tree(bytes);
      const input = Buffer.concat([Buffer.of(0), bytes]).subarray(1);
      const result = readFbx(input);
      assert.deepEqual(result, readFbx(bytes));
      assert.deepEqual(meshOf(result.bytes).bounds.high, [1, 1, 0]);
      assert.ok(scene.objects.has("9007199254740993"));
      assert.deepEqual(scene.root.get("Objects")!.numbers("Data"), [0, 0, 42]);
    }
  for (const invalid of [
    binary(7400, false, 1),
    binary(7500, false, 0xffffffff),
    binary(7700, true).subarray(0, -5),
  ]) {
    assert.throws(() => tree(invalid), /FBX/);
  }
});

function convert(text: string, options?: FbxOptions) {
  const bytes = Buffer.from(text);
  const result = readFbx(bytes, options);
  if (!options) assert.deepEqual(readFbx(bytes), result);
  const { json: document, data: binary } = opened(result.bytes);
  return { document, binary, result, glb: result.bytes };
}

function meshOf(glb: Uint8Array) {
  const parts = read(glb);
  while (parts.length) {
    const part = parts.pop()!;
    if (part.shape) return part.shape;
    parts.push(...part.parts);
  }
  throw new Error("Expected a mesh in the GLB.");
}

const triangle = `Vertices: *9 { a: 0,0,0,100,0,0,0,100,0 }
 PolygonVertexIndex: *3 { a: 0,1,-3 }`;
function fbx(objects: string, links = "", other = "") {
  return `FBXHeaderExtension: { FBXVersion: 7500 }
 Objects: { ${objects} }
 Connections: { ${links} }
 ${other}`;
}

test("FBX preserves pivots, geometry offsets, UV seams, colours and material slots", () => {
  const { glb, document, binary } = convert(
    fbx(
      `
 Model: 1, "Model::Arm", "Null" { Properties70: {
 P: "PreRotation","Vector3D","","",0,0,90
 P: "PostRotation","Vector3D","","",0,0,45
 P: "RotationPivot","Vector3D","","",100,0,0
 P: "Lcl Rotation","Vector3D","","",0,0,45
 } }
 Model: 2, "Model::Hand", "Mesh" { Properties70: { P: "GeometricTranslation","Vector3D","","",0,0,100 } }
 Geometry: 3, "Geometry::Fingers", "Mesh" {
 Vertices: *15 { a: 0,0,0,100,0,0,50,50,0,100,100,0,0,100,0 }
 PolygonVertexIndex: *8 { a: 0,1,2,3,-5, 2,1,-4 }
 LayerElementUV: 0 { MappingInformationType: "ByPolygonVertex" UV: 0,0,1,0,1,1,0,1 UVIndex: 0,1,2,2,3,0,1,2 }
 LayerElementUV: 1 { MappingInformationType: "AllSame" UV: 0.25,0.75 }
 LayerElementColor: 0 { MappingInformationType: "ByPolygon" Colors: 0.5,0,0,0.5,0,1,0,1 }
 LayerElementMaterial: 0 { Materials: 0,1 }
 }
 Material: 4, "Material::Red","" {}
 Material: 5, "Material::Green","" {}
 `,
      `C: "OO",2,1 C: "OO",3,2 C: "OO",4,2 C: "OO",5,2`,
    ),
  );
  const first = document.meshes[0].primitives[0].attributes.COLOR_0;
  const view = document.bufferViews[document.accessors[first].bufferView];
  const color = new Float32Array(binary.buffer, binary.byteOffset + view.byteOffset, 4);
  assert.deepEqual([...color], [Math.fround(0.21404114048223255), 0, 0, 0.5]);
  assert.equal(document.nodes[1].name, "Arm");
  assert.deepEqual(document.nodes[1].children, [2]);
  assert.equal(document.nodes[2].name, "Hand");
  assert.equal(document.meshes[0].name, "Fingers");
  assert.equal(meshOf(glb).mesh.corners.length / 3, 4);
  assert.deepEqual(
    meshOf(glb).bounds.low.map((v) => Math.round(v * 100) + 0),
    [0, -100, 100],
  );
  for (const [i, p] of document.meshes[0].primitives.entries()) {
    assert.equal(p.material, i);
    assert.ok(p.attributes.COLOR_0 && p.attributes.TEXCOORD_1);
  }
});

test("FBX reads embedded images and keeps basename lookup compatible", () => {
  const red = Buffer.from(png({ width: 1, height: 1, rgb: Uint8Array.of(255, 0, 0, 255) }));
  const names: string[] = [];
  const { result, document } = convert(
    fbx(
      `
 Model: 1,"Model::Panel","Mesh" { ${triangle} }
 Material: 2,"Material::Paint","" {}
 Texture: 3,"Texture::Red","" { RelativeFilename: "maps/beside.png" }
 Texture: 4,"Texture::Glow","" { RelativeFilename: "models/other.png" }
 Texture: 5,"Texture::Bump","" {}
 Video: 6,"Video::Normal","Clip" { Content: ,"${red.toString("base64")}" }
 Texture: 7,"Texture::Away","" { RelativeFilename: "../private/missing.png" }
 Texture: 8,"Texture::Link","" { RelativeFilename: "C:\\folder\\away.png" }
 `,
      `C:"OO",2,1 C:"OP",3,2,"DiffuseColor" C:"OP",4,2,"EmissiveColor" C:"OP",5,2,"NormalMap" C:"OO",6,5 C:"OP",7,2,"TransparencyFactor" C:"OP",8,2,"TransparencyFactor"`,
    ),
    {
      file(name) {
        names.push(name);
        return name === "beside.png" || name === "other.png" ? red : undefined;
      },
    },
  );
  assert.equal(document.images.length, 3);
  assert.deepEqual(names, ["beside.png", "other.png", "missing.png", "away.png"]);
  assert.deepEqual(result.missingTextures, ["away.png", "missing.png"]);
});

test("A broken FBX is rejected", () => {
  const model = fbx(`Model: 1,"Model::Panel","Mesh" { ${triangle} }`);
  for (const bad of [
    model.slice(0, -3),
    model.replace("-3", "-30"),
    model.replace("*9", "*900"),
    model.replace("-3", "2"),
  ]) {
    assert.throws(() => convert(bad), /FBX|cycle|animation/i);
  }
});

test("FBX keeps the strongest four weights, a pose fallback and named shape deltas", () => {
  const bones = [0, 1, 2, 3, 4];
  const I = "1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1";
  const { document: d, binary, result } = convert(
    fbx(
      `
 Model: 1,"Model::Body","Mesh" {}
 Geometry: 2,"Geometry::Body","Mesh" { ${triangle} }
 Deformer: 3,"Deformer::Rig","Skin" {}
 Deformer: 4,"Deformer::Face","BlendShape" {}
 Deformer: 5,"SubDeformer::Smile","BlendShapeChannel" { DeformPercent: 25 FullWeights: 100 }
 Geometry: 6,"Geometry::Smile","Shape" { Indexes: 1 Vertices: 0,10,0 }
 Pose: 7,"Pose::Rest","BindPose" { PoseNode: { Node: 1 Matrix: ${I} } }
 ${bones
   .map(
     (i) => `Model: ${10 + i},"Model::Bone${i}","LimbNode" {}
 Deformer: ${20 + i},"SubDeformer::Bone${i}","Cluster" {
 Indexes: 0,1,2 Weights: ${i + 1},1,1 TransformLink: ${I}
 }`,
   )
   .join("\n")}`,
      `C:"OO",2,1 C:"OO",3,2 C:"OO",4,2 C:"OO",5,4 C:"OO",6,5
 ${bones.map((i) => `C:"OO",${10 + i},${20 + i} C:"OO",${20 + i},3`).join("\n")}`,
    ),
  );
  assert.deepEqual(result.leftOut, ["Only the four strongest joint weights per vertex are kept."]);
  const p = d.meshes[0].primitives[0];
  const offset = (i: number) =>
    d.bufferViews[d.accessors[i].bufferView].byteOffset + binary.byteOffset;
  assert.deepEqual(
    [...new Uint16Array(binary.buffer, offset(p.attributes.JOINTS_0), 4)],
    [4, 3, 2, 1],
  );
  assert.deepEqual(
    [...new Float32Array(binary.buffer, offset(p.attributes.WEIGHTS_0), 4)],
    [5, 4, 3, 2].map((n) => Math.fround(n / 14)),
  );
  assert.deepEqual(d.meshes[0].extras.targetNames, ["Smile"]);
  assert.deepEqual(d.meshes[0].weights, [0.25]);
  assert.equal(new Float32Array(binary.buffer, offset(p.targets[0].POSITION), 9)[4], 10);
});

test("FBX takes start at zero and bake a turn about an offset pivot and a shape channel", () => {
  const {
    document: d,
    binary,
    result,
  } = convert(
    fbx(
      `
 Model: 1,"Model::Fan","Mesh" { Properties70: { P:"RotationPivot","Vector3D","","",100,0,0 } }
 Geometry: 2,"Geometry::Fan","Mesh" { ${triangle} }
 Deformer: 3,"Deformer::Face","BlendShape" {}
 Deformer: 4,"SubDeformer::Smile","BlendShapeChannel" { FullWeights: 100 }
 Geometry: 5,"Geometry::Smile","Shape" { Indexes: 1 Vertices: 0,10,0 }
 AnimationStack: 6,"AnimStack::Turn","" { Properties70: {
 P:"LocalStart","KTime","","",46186158000
 P:"LocalStop","KTime","","",92372316000 } }
 AnimationLayer: 7,"AnimLayer::Turn","" {}
 AnimationCurveNode: 8,"AnimCurveNode::R","" {}
 AnimationCurve: 9,"AnimCurve::","" { KeyTime: 46186158000,92372316000 KeyValueFloat: 0,360 }
 AnimationStack: 10,"AnimStack::Grin","" {}
 AnimationLayer: 11,"AnimLayer::Smile","" {}
 AnimationCurveNode: 12,"AnimCurveNode::DeformPercent","" {}
 AnimationCurve: 13,"AnimCurve::","" { KeyTime: 0,46186158000 KeyValueFloat: 0,100 }
 `,
      `C:"OO",2,1 C:"OO",3,2 C:"OO",4,3 C:"OO",5,4
 C:"OO",7,6 C:"OO",8,7 C:"OP",8,1,"Lcl Rotation" C:"OP",9,8,"d|Z"
 C:"OO",11,10 C:"OO",12,11 C:"OP",12,4,"DeformPercent" C:"OP",13,12,"d|DeformPercent"`,
    ),
  );
  assert.deepEqual(result.clips, ["Turn", "Grin"]);
  const [turn, grin] = d.animations;
  assert.deepEqual(
    d.animations.map((a: { name: string }) => a.name),
    result.clips,
  );
  const read = (a: number) => {
    const view = d.bufferViews[d.accessors[a].bufferView];
    return new Float32Array(
      binary.buffer,
      binary.byteOffset + view.byteOffset,
      view.byteLength / 4,
    );
  };
  const sampler =
    turn.samplers[turn.channels.find((c: any) => c.target.path === "translation").sampler];
  const times = read(sampler.input),
    translation = read(sampler.output);
  assert.equal(times[0], 0);
  assert.equal(times.at(-1), 1);
  assert.equal(translation[times.indexOf(0.5) * 3], 200);
  assert.equal(grin.channels[0].target.path, "weights");
  assert.deepEqual([...read(grin.samplers[0].output)], [0, 1]);
});

test("FBX 6.1 reads geometry on the model, string connections and cubic take channels", () => {
  const { document: d } = convert(`FBXHeaderExtension: { FBXVersion: 6100 }
 Objects: { Model:"Model::Arm","Mesh" { ${triangle}
 Properties60: { Property:"Lcl Translation","Lcl Translation","A",0,1,0
 Property:"Smile","Number","A",42 }
 Shape:"Smile" { Indexes:0 Vertices:0,1,0 } }
 Material:"Material::Paint","" {} }
 Connections: { Connect:"OO","Material::Paint","Model::Arm" }
 Takes: { Take:"Raise" { LocalTime:0,46186158000
 Model:"Model::Arm" { Channel:"Transform" { Channel:"T" { Channel:"Y" {
 KeyCount:2 Key: 0,1,U,s,0,0,n,46186158000,3,U,s,0,0,n
 } } } } } }`);
  assert.equal(d.nodes[1].translation[1], 1);
  assert.equal(d.materials[0].name, "Paint");
  assert.deepEqual(d.meshes[0].weights, [0.42]);
  assert.equal(d.animations[0].name, "Raise");
  const output = d.accessors[d.animations[0].samplers[0].output];
  assert.ok(output.count > 2);
});

test("FBX scale inheritance distinguishes RrSs, RSrs and Rrs under a non-uniform parent", () => {
  for (const [mode, width, height] of [
    [0, 3, 2],
    [1, 2, 3],
    [2, 1, 1],
  ]) {
    const { glb } = convert(
      fbx(
        `
 Model:1,"Model::Base","Null" { Properties70: { P:"Lcl Scaling","Vector3D","","",2,3,1 } }
 Model:2,"Model::Tip","Mesh" { ${triangle}
 Properties70: {
 P:"Lcl Translation","Vector3D","","",100,0,0
 P:"Lcl Rotation","Vector3D","","",0,0,90
 P:"InheritType","enum","","",${mode}
 } }`,
        `C:"OO",2,1`,
      ),
    );
    const { low, high } = meshOf(glb).bounds;
    assert.deepEqual(high.map((n, i) => Math.round(n - low[i]!)), [width, height, 0]);
    assert.equal(Math.round(high[0]), 2);
  }
});

test("FBX rejects conflicting IDs, cycles, bad transforms and excessive key expansion", () => {
  const mesh = `Model:1,"Model::Panel","Mesh" { ${triangle} }`;
  for (const text of [
    fbx(mesh + mesh),
    fbx(mesh, 'C:"OO",1,1'),
    fbx(
      mesh.replace(
        "Vertices:",
        'Properties70: { P:"Lcl Scaling","Vector3D","","",1,NaN,1 } Vertices:',
      ),
    ),
    fbx(
      mesh +
        `
 AnimationStack: 2,"AnimStack::Long","" {}
 AnimationLayer: 3,"AnimLayer::Layer","" {}
 AnimationCurveNode:4,"AnimCurveNode::R","" {}
 AnimationCurve:5,"AnimCurve::","" { KeyTime:0,461861580000000 KeyValueFloat:0,360 }
 `,
      'C:"OO",3,2 C:"OO",4,3 C:"OP",4,1,"Lcl Rotation" C:"OP",5,4,"d|X"',
    ),
  ]) {
    assert.throws(() => convert(text), /FBX|cycle|animation/i);
  }
});

test("FBX interpolates between two negative blend shapes on the same channel", () => {
  const { document } = convert(
    fbx(
      `
 Model:1,"Model::Panel","Mesh" {}
 Geometry:2,"Geometry::Panel","Mesh" { ${triangle} }
 Deformer:3,"Deformer::Face","BlendShape" {}
 Deformer:4,"SubDeformer::Turn","BlendShapeChannel" { FullWeights: -100,-50,100 DeformPercent: -75 }
 Geometry:5,"Geometry::Left","Shape" { Indexes: 1 Vertices: -100,0,0 }
 Geometry:6,"Geometry::Middle","Shape" { Indexes: 1 Vertices: -10,0,0 }
 Geometry:7,"Geometry::Right","Shape" { Indexes: 1 Vertices: 100,0,0 }
 `,
      'C:"OO",2,1 C:"OO",3,2 C:"OO",4,3 C:"OO",5,4 C:"OO",6,4 C:"OO",7,4',
    ),
  );
  assert.deepEqual(document.meshes[0].weights, [0.5, 0.5, 0]);
});

test("FBX 6.1 can place a texture on each face without separate materials", () => {
  const white = png({ width: 1, height: 1, rgb: Uint8Array.of(255, 255, 255, 255) });
  const { document, result } = convert(`FBXHeaderExtension: { FBXVersion: 6100 }
 Objects: {
 Model:"Model::Flag","Mesh" {
 Vertices: 0,0,0,1,0,0,0,1,0,1,1,0 PolygonVertexIndex: 0,1,-3,1,3,-3
 LayerElementTexture:0 { MappingInformationType:"ByPolygon" TextureId: 0,1 }
 }
 Texture:"Texture::Face","" { RelativeFilename:"face.png" }
 Texture:"Texture::Back","" { RelativeFilename:"lost.png" }
 }
 Connections: { Connect:"OO","Texture::Face","Model::Flag" Connect:"OO","Texture::Back","Model::Flag" }`, { file: (name) => name === "face.png" ? white : undefined });
  assert.deepEqual(result.missingTextures, ["lost.png"]);
  assert.equal(document.meshes[0].primitives.length, 2);
  assert.equal(document.materials[0].pbrMetallicRoughness.baseColorTexture.index, 0);
});

test("FBX honours the alternate time base declared in header 1004", () => {
  const data = fbx(
    `Model:1,"Model::Arm","Mesh" { ${triangle} }
 AnimationStack:2,"AnimStack::Raise","" {}
 AnimationLayer:3,"AnimLayer::Base","" {}
 AnimationCurveNode:4,"AnimCurveNode::T","" {}
 AnimationCurve:5,"AnimCurve::","" { KeyTime:0,141120000 KeyValueFloat:0,100 }`,
    'C:"OO",3,2 C:"OO",4,3 C:"OP",4,1,"Lcl Translation" C:"OP",5,4,"d|Y"',
  );
  const { document } = convert(
    data.replace(
      "FBXVersion: 7500",
      "FBXHeaderVersion: 1004 FBXVersion: 7700 OtherFlags: { TCDefinition: 0 }",
    ),
  );
  assert.deepEqual(document.accessors[document.animations[0].samplers[0].input].max, [1]);
});

test("FBX samples the new value at a step even when its time rounds down to float32", () => {
  const { document: d, binary } = convert(
    fbx(
      `Model:1,"Model::Panel","Mesh" { ${triangle} }
 AnimationStack:2,"AnimStack::Snap","" {}
 AnimationLayer:3,"AnimLayer::Base","" {}
 AnimationCurveNode:4,"AnimCurveNode::T","" {}
 AnimationCurve:5,"AnimCurve::","" {
 KeyTime:0,53883851000,92372316000 KeyValueFloat:0,10,20 KeyAttrFlags:2,4,4
 }`,
      'C:"OO",2,1 C:"OO",3,2 C:"OO",4,3 C:"OP",4,1,"Lcl Translation" C:"OP",5,4,"d|X"',
    ),
  );
  const sampler = d.animations[0].samplers[0];
  const floats = (id: number) => {
    const v = d.bufferViews[d.accessors[id].bufferView];
    return new Float32Array(binary.buffer, binary.byteOffset + v.byteOffset, v.byteLength / 4);
  };
  const key = floats(sampler.input).indexOf(Math.fround(7 / 6));
  assert.equal(floats(sampler.output)[key * 3], 10);
});

test("FBX adds scale channels to the base layer when the layer requests additive scale", () => {
  const { document: d, binary } = convert(
    fbx(
      `Model:1,"Model::Panel","Mesh" { ${triangle} }
 AnimationStack:2,"AnimStack::Grow","" {}
 AnimationLayer:3,"AnimLayer::Base","" {}
 AnimationCurveNode:4,"AnimCurveNode::S","" { Properties70: { P:"d|X","Number","","",2 } }
 AnimationLayer:5,"AnimLayer::Top","" { Properties70: { P:"ScaleAccumulationMode","enum","","",1 } }
 AnimationCurveNode:6,"AnimCurveNode::S","" {}
 AnimationCurve:7,"AnimCurve::","" { KeyTime:0,46186158000 KeyValueFloat:0,3 }`,
      'C:"OO",2,1 C:"OO",3,2 C:"OO",4,3 C:"OP",4,1,"Lcl Scaling" C:"OO",5,2 C:"OO",6,5 C:"OP",6,1,"Lcl Scaling" C:"OP",7,6,"d|X"',
    ),
  );
  const sampler = d.animations[0].samplers[2],
    v = d.bufferViews[d.accessors[sampler.output].bufferView];
  const values = new Float32Array(
    binary.buffer,
    binary.byteOffset + v.byteOffset,
    v.byteLength / 4,
  );
  assert.equal(values[0], 2);
  assert.equal(values.at(-3), 5);
});

test("warped quads keep four corners and collapsed quads omit only zero-area triangles", () => {
  const { glb, result } = convert(fbx(`
    Model:1,"Model::Fold","Mesh" {
      Vertices: 0,0,0, 2,2,0, 0,1,1, 1,0,0
      PolygonVertexIndex: 0,1,2,-4, 0,1,2,-3, 0,1,1,-1
    }`));
  const shape = meshOf(glb);
  assert.equal(shape.mesh.corners.length, 9);
  assert.equal(shape.mesh.co.length, 12);
  assert.deepEqual(result.leftOut, ["Fold omitted 3 zero-area triangles from collapsed quads."]);
  assert.throws(() => convert(fbx(`
    Model:1,"Model::Fold","Mesh" {
      Vertices: 0,0,0, 1,0,0
      PolygonVertexIndex: 0,1,1,-1
    }`)), /All faces collapsed/);
});

test("JPEG bytes survive unchanged or a caller can supply RGBA8 for a PNG", () => {
  const model = fbx(`
    Model:1,"Model::Panel","Mesh" { ${triangle} }
    Material:2,"Material::Paint","" {}
    Texture:3,"Texture::Paint","" { RelativeFilename:"picture.jpg" }`,
    'C:"OO",2,1 C:"OP",3,2,"DiffuseColor"');
  // Only the size and format header is needed by the reader. The decoder supplies the pixel.
  const header = Uint8Array.of(255, 216, 255, 192, 0, 11, 8, 0, 1, 0, 1, 1, 1, 17, 0);
  const file = () => header;
  const plain = opened(convert(model, { file }).glb);
  assert.equal(plain.json.images[0].mimeType, "image/jpeg");
  assert.deepEqual(plain.view(plain.json.images[0].bufferView).bytes, header);
  const pixels = Uint8Array.of(11, 22, 33, 255);
  const converted = opened(convert(model, {
    file,
    decode(data, type) {
      assert.equal(data, header);
      assert.equal(type, "image/jpeg");
      return { width: 1, height: 1, pixels };
    },
  }).glb);
  assert.equal(converted.json.images[0].mimeType, "image/png");
  assert.deepEqual(unpng(converted.view(converted.json.images[0].bufferView).bytes).rgba, pixels);
  assert.throws(() => convert(model, {
    file, decode: () => ({ width: 1, height: 1, pixels: new Uint8Array() }),
  }), /RGBA8/);
});

test("FBX disambiguates two pictures with the same basename by the stored relative name", () => {
  const paths: [string, string][] = [];
  const { document, binary } = convert(fbx(String.raw`
 Model: 1,"Model::Panel","Mesh" { ${triangle} }
 Material: 2,"Material::Paint","" {}
 Texture: 3,"Texture::Paint","" { RelativeFilename: "red\wood.png" FileName: "C:\export\wood.png" }
 Texture: 4,"Texture::Light","" { RelativeFilename: "blue/wood.png" }
 Texture: 5,"Texture::Bump","" { RelativeFilename: "red\wood.png" }
 `, 'C:"OO",2,1 C:"OP",3,2,"DiffuseColor" C:"OP",4,2,"EmissiveColor" C:"OP",5,2,"NormalMap"'), {
    file(name, written) {
      paths.push([name, written]);
      return png({ width: 1, height: 1, rgb: written.startsWith("red") ? Uint8Array.of(255, 0, 0) : Uint8Array.of(0, 0, 255) });
    },
  });
  assert.deepEqual(paths, [["wood.png", "red\\wood.png"], ["wood.png", "blue/wood.png"]]);
  const mat = document.materials[0];
  assert.equal(document.images.length, 2);
  const image = (i: number) => {
    const view = document.bufferViews[document.images[document.textures[i].source].bufferView];
    return unpng(binary.subarray(view.byteOffset, view.byteOffset + view.byteLength)).rgba;
  };
  assert.deepEqual([...image(mat.pbrMetallicRoughness.baseColorTexture.index)], [255, 0, 0, 255]);
  assert.deepEqual([...image(mat.emissiveTexture.index)], [0, 0, 255, 255]);
});

test("a limb with rotation alone keeps its own position when the next limb translates", () => {
  const { glb, document } = convert(fbx(`
 Model: 1,"Model::Arm","Mesh" { ${triangle}
   Properties70: { P:"Lcl Translation","Lcl Translation","","A",12.5,17,0.25 } }
 Model: 2,"Model::Leg","Mesh" { ${triangle} }
 AnimationStack: 3,"AnimStack::Crouch","" {}
 AnimationLayer: 4,"AnimLayer::Base","" {}
 AnimationCurveNode: 5,"AnimCurveNode::R","" {}
 AnimationCurve: 6,"AnimCurve::","" { KeyTime: 0,46186158000 KeyValueFloat: 0,45 }
 AnimationCurveNode: 7,"AnimCurveNode::T","" {}
 AnimationCurve: 8,"AnimCurve::","" { KeyTime: 0,46186158000 KeyValueFloat: -8,-9 }
 `, `C:"OO",4,3 C:"OO",5,4 C:"OP",5,1,"Lcl Rotation" C:"OP",6,5,"d|Z"
 C:"OO",7,4 C:"OP",7,2,"Lcl Translation" C:"OP",8,7,"d|X"`));
  const { stands } = opened(glb, { clip: 0, at: 0.5 });
  const x = (name: string) => stands[document.nodes.findIndex((n: { name: string }) => n.name === name)]![3]!;
  assert.ok(Math.abs(x("Arm") - 0.125) < 1e-6);
  assert.ok(Math.abs(x("Leg") + 0.085) < 1e-6);
});
