import assert from "node:assert/strict";
import test from "node:test";
import { box, material, model, moving, socket } from "../src/ts/index.ts";
import { glb } from "../src/ts/glb.ts";
import { read, surfaces } from "../src/ts/read.ts";
import { png } from "../src/ts/png.ts";

test("model takes placed parts by name and keeps their pictures through a change", () => {
  const image = { name: "grain", png: png({ width: 1, height: 1, rgb: Uint8Array.of(210, 75, 40) }) };
  const shape = box(1, 2, 3).of(material("oak", "#fff", { image }));
  const child = { name: "board", shape, parts: [], place: { at: [1, 0, 0] as const } };
  const file = glb("door", [{ name: "frame", parts: [child, child], place: { at: [0, 2, 0] } }]).bytes;
  const parts = model(file);
  assert.deepEqual(Object.keys(parts), ["board", "board 2"]);
  assert.equal(parts["frame.board"], parts.board);
  assert.equal(parts["frame.board 2"], parts["board 2"]);
  assert.deepEqual(parts.board!.origin, [1, 2, 0]);
  assert.deepEqual(parts.board!.middle, [1, 2, 0]);
  const next = glb("door", [{ name: "panel", shape: parts.board!.up(3), parts: [] }]).bytes;
  const { json, bytes } = surfaces(next);
  assert.deepEqual(bytes(json.images[0].bufferView), image.png);
  assert.equal(json.materials[0].name, "oak");
  assert.deepEqual(model(next).panel!.middle, [1, 5, 0]);
  assert.deepEqual(model(file).board!.middle, [1, 2, 0]);
});

test("model takes a moment of a named clip and refuses missing poses and broken files", () => {
  const motion = moving({ lid: box(1, 1, 1) }, { clips: { lift: { ease: false, lid: { 0: {}, 1: { move: [0, 2, 0] } } } } });
  const file = glb("lid", motion.parts, motion).bytes;
  assert.deepEqual(model(file, { clip: "lift", at: 0.5 }).lid!.middle, [0, 1, 0]);
  assert.throws(() => model(file, { clip: "open" }), /no clip "open".*lift/);
  assert.throws(() => model(file, { at: 1 }), /give a clip/);
  assert.throws(() => model(file, { clip: "lift", at: -1 }), /second/);
  assert.throws(() => model(file, { clip: "lift", at: 2 }), /ends at 1/);
  assert.throws(() => model(file.slice(0, 28)), /incomplete/);
  assert.throws(() => model(new Uint8Array()), /GLB/);
});

test("a packed part keeps its hinge even when its middle is elsewhere", () => {
  const shape = box(1, 2, 3).up(1).pivot(0, 2, 0);
  const file = glb("flap", [{ name: "flap", shape, parts: [] }], {}, { packed: true }).bytes;
  const flap = model(file).flap!;
  assert.deepEqual(flap.origin, shape.origin);
  assert.deepEqual(flap.middle, shape.middle);
});

test("a picture on an edited part keeps its GLB wrap modes without changing other pictures", () => {
  const pngBytes = png({ width: 1, height: 1, rgb: Uint8Array.of(210, 75, 40) });
  const image = { name: "atlas", png: pngBytes, wrap: [33071, 33648] as const };
  const board = box(1, 2, 3).of(material("oak", "#fff", { image })).uv(([x, y]) => [x, y]);
  const make = (shape: typeof board) => glb("door", [{ name: "panel", shape, parts: [] }]).bytes;
  const { json } = surfaces(make(model(make(board)).panel!.up(1)));
  assert.deepEqual(json.samplers[json.textures[0].sampler], { magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33648 });
  const plain = surfaces(make(board.of(material("tile", "#fff", { image: { name: "tile", png: pngBytes } }))));
  assert.equal(plain.json.samplers.length, 2);
  assert.equal(plain.json.textures[0].sampler, 0);
});

test("moving keeps a finished rig, its sockets and its samplers down to the last byte", () => {
  const source = moving({ group: { coat: box(1, 2, 1).stand().follow(([, y]) => ({ hip: 1 - y / 2, chest: y / 2 }))
    .morph("breathe", ([x, y, z]) => [x, y, z * 1.2]), clasp: socket([0, 1, 0], [1, 0, 0]).follow("chest") } }, {
    bones: { hip: { from: [0, 0, 0], to: [0, 1, 0] }, chest: { on: "hip", to: [0, 2, 0] } },
    layers: { body: "hip" }, clips: {
      walk: { loop: true, speed: 2, layer: "body", extras: { steps: [0.2, 0.7] }, seconds: 1, hip: [{}, { turn: [0, 25, 0] }] },
      sigh: { coat: { 0: {}, 1: { breathe: 1 } } },
    },
  });
  for (const packed of [true, false]) {
    const file = glb("coat", source.parts, source, { packed }).bytes;
    const next = moving(model(file));
    assert.deepEqual(glb("coat", next.parts, next).bytes, file);
    for (const clip of next.clips) for (let k = 0; k < 30; k++) {
      const at = next.long(clip.name) * k / 29;
      assert.deepEqual(next.at(clip.name, at)[0]!.parts[0]!.shape!.mesh.co, read(file, { clip: next.clips.indexOf(clip), at })[0]!.parts[0]!.shape!.mesh.co);
    }
    assert.equal(surfaces(glb("coat", next.parts, next, { unsigned: true }).bytes).json.asset.generator, undefined);
  }
});

test("a new part follows a replacement around the old pivot or one of its own", () => {
  const source = moving({ lid: box(2, 1, 1).right(1) }, { clips: { lift: { lid: { 0: {}, 1: { turn: [0, 0, 90] } } } } });
  for (const packed of [false, true]) {
    const parts = model(glb("lid", source.parts, source, { packed }).bytes);
    const edit = moving(parts, { parts: { lid: box(3, 1, 1).right(2), knob: box(0.2, 0.2, 0.2).right(3).follow("lid") } });
    const end = model(glb("lid", edit.parts, edit).bytes, { clip: "lift", at: 1 });
    // Compare with the rotation actually in the file. A packed quaternion is rounded to 16 bits.
    const sine = packed ? 2 * (Math.round(Math.SQRT1_2 * 32767) / 32767) ** 2 : 2 * Math.fround(Math.SQRT1_2) ** 2;
    assert.ok(Math.abs(end.lid!.middle[1] - sine) < 1e-7);
    assert.ok(Math.abs(end.knob!.middle[1] - 2 * sine) < 1e-7);
    const moved = moving(parts, { pivots: { lid: [0, 0, 0] } });
    assert.ok(Math.abs(model(moved.file!, { clip: "lift", at: 1 }).lid!.middle[1] - sine) < 1e-7);
    assert.throws(() => moving(parts, { parts: { lid: null } }), /lid.*lift/);
  }
});

function changed(file: Uint8Array, edit: (json: any) => void): Uint8Array {
  const size = new DataView(file.buffer, file.byteOffset).getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + size)));
  edit(json);
  const text = Buffer.from(JSON.stringify(json));
  const out = Buffer.concat([file.subarray(0, 20), text, Buffer.alloc(-text.length & 3, 32), file.subarray(20 + size)]);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE((text.length + 3) & ~3, 12);
  return out;
}

test("only one instance changes, and removing another leaves the paths and clips of the rest", () => {
  const made = moving({ pair: { a: box(1, 1, 1), b: box(1, 1, 1).right(2) }, c: box(1, 1, 1).up(3) },
    { clips: { roll: { b: { 0: {}, 1: { move: [1, 0, 0] } } } } });
  const file = changed(glb("pair", made.parts, made).bytes, (json) => {
    json.nodes[2].name = "a";
    json.nodes[2].mesh = json.nodes[1].mesh;
  });
  const old = model(file);
  const next = moving(old, { parts: { a: old.a!.scale(2), c: null } });
  const end = model(next.file!, { clip: "roll", at: 1 });
  assert.deepEqual(Object.keys(end), ["a", "a 2"]);
  assert.deepEqual(end.a!.size, [2, 2, 2]);
  assert.deepEqual(end["a 2"]!.middle, [3, 0, 0]);
  assert.deepEqual(end["a 2"]!.size, [1, 1, 1]);
});

function coat(packed = false) {
  const source = moving({ coat: box(1, 2, 1).stand().follow(([, y]) => ({ hip: y ? 0.25 : 1, chest: y ? 0.75 : 0 }))
    .morph("wide", ([x, y, z]) => [x * 1.4, y, z]) }, {
    bones: { hip: { from: [0, 0, 0], to: [0, 1, 0] }, chest: { on: "hip", to: [0, 2, 0] } },
    clips: { sigh: { chest: { 0: {}, 1: { turn: [0, 0, 35] } }, coat: { 0: {}, 1: { wide: 1 } } } },
  });
  return changed(glb("coat", source.parts, source, { packed }).bytes, (json) => {
    json.nodes.find((n: any) => n.name === "chest").scale = [1.2, 1.1, 1];
    json.nodes.find((n: any) => n.name === "hip").translation = [0.1, 0, 0];
    json.meshes[0].weights = [0.25];
  });
}

test("the skin keeps its weights and morphs away from bind pose, and a badge follows both", () => {
  for (const packed of [false, true]) {
    const file = coat(packed);
    const old = model(file);
    const badge = box(0.05, 0.05, 0.02).at(...old.coat!.bounds.high).follow(old.coat!);
    const edit = moving(old, { parts: { coat: old.coat!.paint(() => "#abc").uv(([x, y]) => [x, y]), badge,
      hat: box(0.5, 0.2, 0.5).up(2).follow("chest") } });
    const { json } = surfaces(edit.file!);
    assert.equal(json.nodes.find((n: any) => n.name === "badge").skin, 0);
    assert.equal(json.animations[0].channels.filter((c: any) => c.target.path === "weights").length, 2);
    for (let k = 0; k < 30; k++) {
      const at = { clip: "sigh", at: k / 29 };
      const before = model(file, at).coat!;
      const now = model(edit.file!, at);
      for (const p of before.points) assert.ok(now.coat!.points.some((q) => p.every((x, a) => Math.abs(x - q[a]!) < 1e-6)));
      assert.ok(now.badge!.points.some((q) => before.points.some((p) => Math.hypot(...p.map((x, a) => x - q[a]!)) < 0.05)));
    }
  }
});

test("new points of a skin take the weights of its surface", () => {
  const old = model(coat());
  const coatPart = old.coat!;
  for (const shape of [coatPart.subdivide(1, 1), coatPart.round(0.02), coatPart.subdivide(2, 1).simplify(30), coatPart.remesh(0.12),
    coatPart.union(box(0.5, 0.5, 0.5).at(0.7, 1, 0)), coatPart.cut(box(0.3, 3, 0.3).up(1)), box(1, 2, 1).stand()]) {
    const edit = moving(old, { parts: { coat: shape } });
    const end = model(edit.file!, { clip: "sigh", at: 1 }).coat!;
    assert.ok(end.middle[0] < shape.middle[0]);
    assert.ok(end.mesh.co.every(Number.isFinite));
  }
});

test("attachments and unsupported attributes are named before anything can disappear", () => {
  const made = moving({ base: box(1, 1, 1), socket_top: socket([0, 1, 0]).follow("base") });
  const file = changed(glb("base", made.parts, made).bytes, (d) => {
    const p = d.meshes[0].primitives[0];
    p.attributes._WEAR = p.attributes.NORMAL;
  });
  const old = model(file);
  assert.throws(() => moving(old, { parts: { base: null } }), /base.*socket_top/);
  assert.throws(() => moving(old, { parts: { panel: box(1, 1, 1).follow("missing") } }), /panel.*missing/);
  assert.match(moving(old, { parts: { base: old.base!.metal() } }).notes.join(), /base.*_WEAR/);
});

test("clips on old bones can be added, replaced or left out by name", () => {
  const old = model(coat());
  const nod = { seconds: 1, loop: true, layer: "body", speed: 0.5, extras: { beat: 0.2 },
    chest: [{}, { turn: [0, 0, 40], scale: 2 }], coat: [{}, { wide: 1 }] } as const;
  const added = moving(old, { clips: { nod }, parts: { band: box(0.2, 0.2, 0.2).up(2).follow(old.coat!) } });
  assert.deepEqual(added.clips.map((c) => c.name), ["sigh", "nod"]);
  const { json } = surfaces(added.file!);
  assert.deepEqual(json.animations[1].extras, { loop: true, layer: "body", speed: 0.5, beat: 0.2 });
  assert.equal(json.animations[1].channels.filter((c: any) => c.target.path === "weights").length, 2);
  assert.ok(Math.abs(added.clips[1]!.tracks.find((t) => t.what === "scale")!.values[0]! - 1.2) < 1e-6);
  const replaced = moving(model(added.file!), { clips: { sigh: { hip: { 0: {}, 2: { move: [1, 0, 0] } } }, nod: null } });
  assert.deepEqual(replaced.clips.map((c) => c.name), ["sigh"]);
  assert.equal(replaced.long("sigh"), 2);
  assert.ok(Math.abs(model(replaced.file!, { clip: "sigh", at: 2 }).coat!.middle[0] - old.coat!.middle[0] - 1) < 1e-6);
  assert.throws(() => moving(old, { clips: { missing: null } }), /missing/);
  assert.throws(() => moving(old, { clips: { nod: { absent: { 0: {} } } } }), /absent.*chest/);
});

test("repeated repairs keep one copy of a skin and its animation samplers", () => {
  let file = coat(true);
  const counts: number[][] = [];
  for (let k = 0; k < 3; k++) {
    const old = model(file);
    file = moving(old, { parts: { coat: old.coat!.right(0.1) },
      clips: { nod: { chest: { 0: {}, 1: { turn: [k + 1, 0, 0] } } } } }).file!;
    const { json } = surfaces(file);
    assert.equal(json.meshes.length, 1);
    counts.push([json.accessors.length, json.bufferViews.length, json.buffers[0].byteLength]);
    assert.ok(model(file, { clip: "sigh", at: 0.5 }).coat!.points.every((p) => p.every(Number.isFinite)));
  }
  assert.deepEqual(counts[0], counts[2]);
});

test("curved tracks retain their tangents when a part changes", () => {
  const source = moving({ lid: box(1, 1, 1) }, { clips: { lift: { ease: false, lid: [
    { move: [0, 0, 0] }, {}, { move: [0, 2, 0] }, {}, { move: [0, 1, 0] }, {},
  ], seconds: 5 } } });
  const file = changed(glb("lid", source.parts, source).bytes, (json) => {
    const sampler = json.animations[0].samplers[0];
    sampler.interpolation = "CUBICSPLINE";
    Object.assign(json.accessors[sampler.input], { count: 2, max: [1] });
  });
  const old = model(file);
  const out = moving(old, { parts: { lid: old.lid!.scale(2) } });
  assert.equal(surfaces(out.file!).json.animations[0].samplers[0].interpolation, "CUBICSPLINE");
  assert.equal(out.places("lift", 0.5).get("lid")![7], 0.75);
  assert.equal(out.at("lift", 0.5)[0]!.shape!.middle[1], 0.75);
});

test("the poses of a saved clip share the same picture", () => {
  const image = { name: "mark", png: png({ width: 1, height: 1, rgb: Uint8Array.of(20, 75, 40) }) };
  const source = moving({ lid: box(1, 1, 1).of(material("lid", "#fff", { image })) },
    { clips: { lift: { lid: { 0: {}, 1: { move: [0, 1, 0] } } } } });
  const out = moving(model(glb("lid", source.parts, source).bytes));
  const picture = (at: number) => out.at("lift", at)[0]!.shape!.materials[0]!.image;
  assert.ok(picture(0));
  assert.equal(picture(0), picture(0.5));
});

test("a new hinge keeps the travel of a rigid part and leaves a shared track alone", () => {
  const source = moving({ lid: box(2, 1, 1).right(1), handle: box(1, 1, 1).right(1) }, {
    clips: { lift: { lid: { 0: {}, 1: { turn: [0, 0, 90], move: [0, 1, 0] } } } },
  });
  const file = changed(glb("lid", source.parts, source).bytes, (d) => {
    const channels = d.animations[0].channels;
    channels.push({ sampler: channels.find((c: any) => c.target.path === "translation").sampler, target: { path: "translation", node: 1 } });
  });
  const edit = moving(model(file), { pivots: { lid: [0, 0, 0] } });
  const end = model(edit.file!, { clip: "lift", at: 1 });
  assert.ok(Math.abs(end.lid!.middle[1] - 2) < 1e-6);
  assert.deepEqual(end.handle!.middle, [1, 1, 0]);
});

test("a repair keeps vertex alpha and rejects edits it cannot keep", () => {
  const lid = box(1, 1, 1).color("#789");
  const file = glb("lid", [{ name: "lid", shape: lid, parts: [] }]).bytes;
  const { json, bytes } = surfaces(file);
  const color = json.accessors[json.meshes[0].primitives[0].attributes.COLOR_0];
  bytes(color.bufferView)[7] = 127; // half opaque, as a normalized unsigned short
  const old = model(file);
  const edit = moving(old, { parts: { lid: old.lid!.up(1) } });
  assert.doesNotMatch(edit.notes.join(), /vertex alpha/);
  const next = surfaces(glb("lid", edit.parts, edit).bytes);
  const changed = next.json.meshes[next.json.nodes[0].mesh].primitives[0];
  assert.ok(next.bytes(next.json.accessors[changed.attributes.COLOR_0].bufferView).some((v, k) => k % 8 === 7 && v === 127));
  old.lid = lid;
  assert.throws(() => moving(old), /changed in place.*moving/);
});

test("new morphs on a finished skin keep old poses, defaults and followers with different forms", () => {
  for (const packed of [false, true]) {
    const file = changed(coat(packed), (d) => { d.nodes.find((n: any) => n.skin === 0).weights = [0.4]; });
    const old = model(file), skin = old.coat!;
    const added = skin.morph("up", skin.up(0.2)).morph("out", ([x, y, z]) => [x, y, z * 2]);
    const badge = box(0.02, 0.02, 0.02).at(...skin.bounds.high).follow(skin);
    const next = moving(old, { parts: { coat: added, badge }, clips: {
      lift: { coat: { 0: {}, 1: { up: 1, out: 1, wide: 0.4 } } },
    } });
    const { json } = surfaces(next.file!);
    const node = json.nodes.find((n: any) => n.name === "coat");
    assert.deepEqual(node.weights, [0.4, 0, 0]);
    assert.deepEqual(json.meshes[node.mesh].weights, [0.25, 0, 0]);
    assert.deepEqual(json.meshes[node.mesh].extras.targetNames, ["wide", "up", "out"]);
    for (const at of [0, 0.4, 1]) {
      const pose = { clip: "sigh", at };
      const end = model(next.file!, pose);
      const before = model(file, pose).coat!;
      for (const p of before.points) assert.ok(end.coat!.points.some((q) => p.every((x, a) => Math.abs(x - q[a]!) < 1e-6)));
      assert.ok(end.badge!.points.some((q) => before.points.some((p) => Math.hypot(...p.map((x, a) => x - q[a]!)) < 0.05)));
    }
    const up = model(next.file!, { clip: "lift", at: 1 }).coat!;
    assert.ok(Math.abs(up.middle[1] - skin.middle[1] - 0.2) < 1e-6);
    assert.ok(Math.abs(up.size[2] - skin.size[2] * 2) < 1e-6);
    assert.throws(() => moving(old, { parts: { coat: skin.morph("wide", skin.up(1)) } }), /coat.*wide.*another name/);
  }
});

test("the first morph of one rigid instance leaves the other alone", () => {
  const lid = { name: "lid", shape: box(1, 1, 1), parts: [] };
  const file = changed(glb("pair", [lid, lid]).bytes, (d) => { d.nodes[1].mesh = d.nodes[0].mesh; });
  const old = model(file);
  const next = moving(old, { parts: { lid: old.lid!.morph("dent", old.lid!.scale(1, 0.5, 1)) },
    clips: { crush: { lid: { 0: {}, 1: { dent: 1 } } } } });
  const end = model(next.file!, { clip: "crush", at: 1 });
  assert.equal(end.lid!.size[1], 0.5);
  assert.equal(end["lid 2"]!.size[1], 1);
});

test("adding a form pads both tangents of a cubic morph track and leaves its other instance alone", () => {
  const boxy = box(1, 1, 1);
  const lid = boxy.morph("lift", boxy.up(1));
  const source = moving({ lid, copy: lid }, { clips: { open: { ease: false, seconds: 5,
    lid: [{}, {}, { lift: 2 }, {}, { lift: 1 }, {}] } } });
  const file = changed(glb("pair", source.parts, source).bytes, (d) => {
    const clip = d.animations[0], sampler = clip.samplers[0];
    sampler.interpolation = "CUBICSPLINE";
    Object.assign(d.accessors[sampler.input], { count: 2, max: [1] });
    clip.channels.push({ sampler: 0, target: { path: "weights", node: 1 } });
  });
  const old = model(file);
  const next = moving(old, { parts: { lid: old.lid!.morph("slide", old.lid!.right(1)) } });
  const pose = model(next.file!, { clip: "open", at: 0.5 });
  assert.deepEqual(pose.lid!.middle, [0, 0.75, 0]);
  assert.deepEqual(pose.copy!.middle, [0, 0.75, 0]);
});

test("a replacement skeleton discards old joint indices and carries expressions, parts and sockets", () => {
  const old = moving({
    body: box(0.4, 2, 0.4).stand().follow(([, y]) => ({ lower: 1 - y / 2, upper: y / 2 }))
      .morph("wide", ([x, y, z]) => [x * 2, y, z]),
    cap: box(0.4, 0.2, 0.4).up(2).follow("upper"),
    grip: socket([0, 2, 0], [1, 0, 0]).follow("upper"),
  }, { bones: { lower: { from: [0, 0, 0], to: [0, 1, 0] }, upper: { on: "lower", to: [0, 2, 0] } },
    clips: { nod: { upper: { 0: {}, 1: { turn: [0, 0, 25] } } } } });
  for (const packed of [false, true]) {
    const file = glb("figure", old.parts, old, { packed }).bytes;
    const saved = model(file);
    const bones = { base: { from: [0, 0, 0], to: [0, 1, 0] }, tip: { on: "base", to: [0, 2, 0] } } as const;
    const bind = () => moving(saved, { bones, parts: { cap: saved.cap!.follow("tip") }, attach: { grip: "tip" },
      clips: { bend: { tip: { 0: {}, 1: { turn: [0, 0, 90] } }, body: { 0: {}, 1: { wide: 1 } } } } });
    const next = bind();
    assert.ok(next.notes.some((s) => s.includes("nod")));
    const bytes = glb("figure", next.parts, next).bytes;
    const again = bind();
    assert.deepEqual(glb("figure", again.parts, again).bytes, bytes);
    const { json } = surfaces(bytes);
    assert.deepEqual(json.skins[0].joints.map((i: number) => json.nodes[i].name), ["base", "tip"]);
    assert.deepEqual(json.meshes.find((m: any) => m.name === "body").extras.targetNames, ["wide"]);
    const end = model(bytes, { clip: "bend", at: 1 });
    assert.ok(Math.abs(end.cap!.middle[0] + 1) < 0.0001);
    assert.ok(end.body!.bounds.low[0] < -0.95);
    const grip = json.nodes.findIndex((n: any) => n.name === "grip");
    assert.ok(json.nodes.find((n: any) => n.name === "tip").children.includes(grip));
    assert.ok(Math.abs(json.nodes[grip].rotation[1] - Math.SQRT1_2) < 1e-6);
    assert.throws(() => moving(saved, { bones, attach: { grip: "lost" } }), /grip.*lost.*base/);
    assert.throws(() => moving(saved, { bones, attach: { missing: "tip" } }), /missing.*attach/);
    assert.deepEqual(glb("figure", moving(saved).parts, moving(saved)).bytes, file);
  }
});

test("paths distinguish repeated node names and cannot hide literal names", () => {
  const wheel = { name: "wheel", shape: box(1, 1, 1), parts: [] };
  const file = glb("cart", [
    { name: "left", parts: [wheel] }, { name: "right", parts: [wheel] }, { ...wheel, name: "left.wheel" },
  ]).bytes;
  const cart = model(file);
  assert.deepEqual(Object.keys(cart), ["wheel", "wheel 2", "left.wheel"]);
  assert.notEqual(cart["left.wheel"], cart.wheel);
  assert.equal(cart["left.wheel 2"], cart.wheel);
  assert.equal(cart["right.wheel"], cart["wheel 2"]);
  assert.throws(() => moving(cart, { parts: { "right.wheel": null, "wheel 2": null } }), /two changes/);
});
