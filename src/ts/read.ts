import type { Part, Place } from "./glb.ts";
import { call, op, COLOR, MAPS, MATERIAL, maths, MORPH, NORMAL, UV, WEIGHT, type Layer } from "./kernel.ts";
import { back, NOWHERE, placed, times, type Clip, type Matrix, type Skeleton, type Track } from "./rig.ts";
import { Shape, store, type Point, type Texture } from "./shape.ts";

/** What a GLB file holds: what `glb` takes to write it again. */
export interface Model {
  name: string;
  parts: Part[];
  skeletons: Skeleton[];
  clips: Clip[];
}

/** How a model with clips and morphs stands: at a second of a clip, by its place in the file, or with one morph all the way on and the
 * others off. */
export interface Stance { clip?: number; at?: number; morph?: string; together?: { clip: number; at: number }[] }

type Pose = Stance | ((document: any) => Stance);

/** A binary glTF file as parts that stand still. Their shapes hold where they are in the model. */
export const read = (file: Uint8Array, stance: Pose = {}, edit?: Editing): Part[] => unpack(file, true, stance, edit).parts;

/** Checks sample every clip. Share the pictures of this file across those poses. */
export function playback(file: Uint8Array) {
  const pictures = new Map<string, Texture>();
  // What doesn't bend is built once. Each pose only moves it.
  const rigid = new Map<string, Shape>();
  return (stance: Stance = {}) => unpack(file, true, stance, undefined, pictures, rigid).parts;
}

interface Editing {
  materials: Map<number, number>;
  nodes: Map<Shape, number>;
}

/** The words of a clip that only a game knows. */
const others = ({ loop: _l, speed: _s, layer: _y, ...extras }: Record<string, never> = {}) => (Object.keys(extras).length ? { extras } : {});

/** A binary glTF file as parts with places of their own, its skeletons and its clips. */
export const open = (file: Uint8Array, stance: Stance = {}): Model => unpack(file, false, stance);

/** What one morph moves in the whole model: the objects, how many of their points, and how far at most. */
export interface Morphed { name: string; meshes: string[]; vertices: number; reach: number; points: Point[]; facing: Point }

/** The morphs of a binary glTF file by name, each with the places its points leave and reach, and the way they face together. */
export function morphs(file: Uint8Array): Morphed[] {
  const { json, numbers, stands, pose: posed, pull: pulled } = opened(file);
  const found = new Map<string, Morphed>();
  for (const [at, n] of (json.nodes ?? []).entries()) {
    const mesh = json.meshes?.[n.mesh];
    if (!mesh || !stands[at]) continue;
    const pose = posed(json.skins?.[n.skin]);
    for (const p of mesh.primitives) for (const [k, target] of (p.targets ?? []).entries()) {
      const name: string = mesh.extras?.targetNames?.[k] ?? `Morph ${k}`;
      const one = found.get(name) ?? { name, meshes: [], vertices: 0, reach: 0, points: [], facing: [0, 0, 0] };
      found.set(name, one);
      if (target.POSITION === undefined) continue;
      const [from, by] = [numbers(p.attributes.POSITION), numbers(target.POSITION)];
      const out = p.attributes.NORMAL === undefined ? new Float64Array(from.length) : numbers(p.attributes.NORMAL);
      const pull = pulled(p.attributes, from.length / 3, pose.length);
      for (let i = 0; i < from.length / 3; i++) {
        const { m, all } = pose.length ? held(pose, pull, i) ?? { m: NOWHERE, all: 1 } : { m: stands[at]!, all: 1 };
        move(from, i, m, all);
        move(by, i, m, all, 0);
        move(out, i, m, all, 0);
        const [x, y, z] = [by[i * 3]!, by[i * 3 + 1]!, by[i * 3 + 2]!];
        const far = Math.sqrt(x * x + y * y + z * z);
        // Less than a tenth of a millimetre is rounding.
        if (far <= 0.0001) continue;
        const name = n.name ?? mesh.name ?? `Mesh_${n.mesh}`;
        if (!one.meshes.includes(name)) one.meshes.push(name);
        one.vertices++;
        one.reach = Math.max(one.reach, far);
        const rest = [from[i * 3]!, from[i * 3 + 1]!, from[i * 3 + 2]!] as const;
        one.points.push([...rest], [rest[0] + x, rest[1] + y, rest[2] + z]);
        one.facing = [0, 1, 2].map((r) => one.facing[r]! + out[i * 3 + r]!) as unknown as Point;
      }
    }
  }
  return [...found.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
}

/** A file opened: what it says, its numbers, and where every node stands when nothing moves. */
interface Opened {
  json: any;
  data: Uint8Array;
  view(at: number): { bytes: Uint8Array; stride: number | undefined };
  numbers(at: number): Float64Array;
  roots: number[];
  stands: Matrix[];
  /** How far each morph of a node's mesh is on. */
  morphed(node: number): number[];
  /** The node that only holds the shape of another, by that other: whole numbers need a scale, which is no business of the part. */
  holds: Map<number, number>;
  /** Where each bone of a skin takes a point of the shape in the pose the parts stand in. */
  pose(skin: any): Matrix[];
  /** How much each bone moves each of the points of a surface, one number for every bone. */
  pull(attributes: any, points: number, bones: number): Float64Array;
}

/** What a track says at a second. Its keys are in order, and before the first and after the last nothing changes. */
export function said(times: Float64Array, values: Float64Array, how: string | undefined, second: number, turn: boolean): number[] {
  const curved = how === "CUBICSPLINE";
  const wide = values.length / times.length / (curved ? 3 : 1);
  // A key of a curve has the way it comes in, its value and the way it goes out.
  const key = (k: number, part = 1) => Array.from(values.subarray((k * (curved ? 3 : 1) + (curved ? part : 0)) * wide, (k * (curved ? 3 : 1) + (curved ? part : 0) + 1) * wide));
  let k = times.findLastIndex((t) => t <= second);
  if (k < 0) return key(0);
  if (k >= times.length - 1 || how === "STEP") return key(k);
  const long = times[k + 1]! - times[k]!;
  const t = (second - times[k]!) / long;
  const [a, b] = [key(k), key(k + 1)];
  let [p, q] = [1 - t, t];
  if (curved) {
    const [out, into] = [key(k, 2), key(k + 1, 0)];
    const made = a.map((x, i) => (2 * t ** 3 - 3 * t ** 2 + 1) * x + (t ** 3 - 2 * t ** 2 + t) * long * out[i]! + (3 * t ** 2 - 2 * t ** 3) * b[i]! + (t ** 3 - t ** 2) * long * into[i]!);
    return turn ? unit(made) : made;
  }
  if (turn) {
    // The short way round, evenly.
    const near = a.reduce((n, x, i) => n + x * b[i]!, 0);
    if (Math.abs(near) < 0.9995) {
      const [sin, wideness] = [maths("sin"), maths("acos")(Math.abs(near))];
      [p, q] = [sin((1 - t) * wideness) / sin(wideness), sin(t * wideness) / sin(wideness)];
    }
    if (near < 0) q = -q;
  }
  const made = a.map((x, i) => x * p + b[i]! * q);
  return turn ? unit(made) : made;
}

const unit = (v: number[]): number[] => {
  const long = Math.sqrt(v.reduce((n, x) => n + x * x, 0)) || 1;
  return v.map((x) => x / long);
};

export function opened(file: Uint8Array, choice: Pose = {}): Opened {
  const head = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (file.length < 20 || head.getUint32(0, true) !== 0x46546c67) throw new Error("This is not a GLB file.");
  const size = head.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + size)));
  const stance = typeof choice === "function" ? choice(json) : choice;
  const data = file.subarray(28 + size);
  const view = (at: number) => {
    const v = json.bufferViews[at];
    return { bytes: data.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength), stride: v.byteStride as number | undefined };
  };
  const numbers = (at: number): Float64Array => {
    const a = json.accessors[at];
    const wide = ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 } as Record<string, number>)[a.type]!;
    const out = a.bufferView === undefined ? new Float64Array(a.count * wide) : plain(a, wide);
    if (a.sparse) {
      const { count, indices, values } = a.sparse;
      const which = plain({ ...indices, count }, 1);
      const what = plain({ ...values, count, componentType: a.componentType, normalized: a.normalized }, wide);
      for (let i = 0; i < count; i++) out.set(what.subarray(i * wide, (i + 1) * wide), which[i]! * wide);
    }
    return out;
  };
  const plain = (a: { bufferView: number; byteOffset?: number; componentType: number; count: number; normalized?: boolean }, wide: number): Float64Array => {
    const { bytes, stride } = view(a.bufferView);
    const from = new DataView(bytes.buffer, bytes.byteOffset + (a.byteOffset ?? 0));
    const kind = a.componentType;
    const each = kind === 5126 || kind === 5125 ? 4 : kind === 5123 || kind === 5122 ? 2 : 1;
    const out = new Float64Array(a.count * wide);
    const top = a.normalized ? { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[kind]! : 1;
    for (let i = 0; i < a.count; i++)
      for (let k = 0; k < wide; k++) {
        const p = i * (stride ?? each * wide) + k * each;
        const x =
          kind === 5126 ? from.getFloat32(p, true) : kind === 5125 ? from.getUint32(p, true) : kind === 5123 ? from.getUint16(p, true)
          : kind === 5122 ? from.getInt16(p, true) : kind === 5121 ? from.getUint8(p) : from.getInt8(p);
        out[i * wide + k] = x / top;
      }
    return out;
  };
  // What the clip makes of each node at that second.
  const moved = new Map<number, { translation?: number[]; rotation?: number[]; scale?: number[]; weights?: number[] }>();
  for (const { clip: index, at } of stance.together ?? (stance.clip === undefined ? [] : [{ clip: stance.clip, at: stance.at }])) {
    const clip = json.animations?.[index];
    if (!clip) throw new Error(`This model has no clip ${index}.`);
    for (const { sampler, target } of clip.channels) {
      if (target.node === undefined || !["translation", "rotation", "scale", "weights"].includes(target.path)) continue;
      const { input, output, interpolation } = clip.samplers[sampler];
      moved.set(target.node, { ...moved.get(target.node), [target.path]: said(numbers(input), numbers(output), interpolation, at ?? 0, target.path === "rotation") });
    }
  }
  const morphed = (at: number): number[] => {
    const n = json.nodes[at];
    const mesh = json.meshes[n.mesh];
    const count: number = mesh.primitives[0]?.targets?.length ?? 0;
    const own: number[] = moved.get(at)?.weights ?? n.weights ?? mesh.weights ?? [];
    return Array.from({ length: count }, (_, k) => (stance.morph === undefined ? own[k] ?? 0 : (mesh.extras?.targetNames?.[k] ?? `Morph ${k}`) === stance.morph ? 1 : 0));
  };
  // Everywhere a part stands when nothing moves, for the shapes that bones bend.
  const stands: Matrix[] = [];
  const stand = (at: number, above: Matrix): void => {
    const n = json.nodes[at];
    stands[at] = times(above, n.matrix ? turned(n.matrix) : placed(own({ ...n, ...moved.get(at) })));
    for (const c of n.children ?? []) stand(c, stands[at]!);
  };
  const roots: number[] = json.scenes?.[json.scene ?? 0]?.nodes ?? [];
  for (const n of roots) stand(n, NOWHERE);
  const pose = (skin: any): Matrix[] => {
    const inverse = skin?.inverseBindMatrices === undefined ? undefined : numbers(skin.inverseBindMatrices);
    return (skin?.joints ?? []).map((j: number, k: number) => {
      const rest = stands[j] ?? NOWHERE;
      return inverse ? times(rest, turned(inverse.subarray(k * 16, k * 16 + 16))) : rest;
    });
  };
  const pull = (attributes: any, points: number, bones: number): Float64Array => {
    const out = new Float64Array(points * bones);
    for (let set = 0; bones && attributes[`JOINTS_${set}`] !== undefined; set++) {
      const [joints, much] = [numbers(attributes[`JOINTS_${set}`]), numbers(attributes[`WEIGHTS_${set}`])];
      for (let k = 0; k < joints.length; k++) if (much[k]) out[(k >> 2) * bones + joints[k]!]! += much[k]!;
    }
    return out;
  };
  const holds = new Map<number, number>();
  for (const [at, n] of (json.nodes ?? []).entries())
    for (const c of n.children ?? []) {
      const { mesh, skin, name, children } = json.nodes[c];
      if (n.mesh === undefined && mesh !== undefined && skin === undefined && name === undefined && !children && n.name === json.meshes[mesh].name && !holds.has(at)) holds.set(at, c);
    }
  return { json, data, view, numbers, roots, stands, holds, morphed, pose, pull };
}

/** Where the bones hold point `i`: their matrices added by how much each moves it, and how much that is together. Nothing where none does. */
function held(pose: Matrix[], pull: Float64Array, i: number): { m: Matrix; all: number } | undefined {
  const m = new Array<number>(12).fill(0);
  let all = 0;
  for (let b = 0; b < pose.length; b++) {
    const w = pull[i * pose.length + b]!;
    all += w;
    if (w) for (let k = 0; k < 12; k++) m[k] = m[k]! + pose[b]![k]! * w;
  }
  return all ? { m, all } : undefined;
}

/** Moves point `i` of a list by a matrix, or by several added up to `all`. With `one` as 0 it is a way, not a place. */
function move(a: Float64Array, i: number, m: Matrix, all = 1, one = 1): void {
  const [x, y, z] = [a[i * 3]!, a[i * 3 + 1]!, a[i * 3 + 2]!];
  for (let r = 0; r < 3; r++) a[i * 3 + r] = (m[r * 4]! * x + m[r * 4 + 1]! * y + m[r * 4 + 2]! * z + one * m[r * 4 + 3]!) / all;
}

/** The place a node gives itself. */
export const own = (n: any): Place => (n.matrix ? apart(turned(n.matrix)) : { ...(n.translation && { at: n.translation }), ...(n.rotation && { turn: n.rotation }), ...(n.scale && { scale: n.scale }) });

/** Each distinct mapping gets one UV set, in order of first use. */
export function textureMaps(m: any) {
  const p = m?.pbrMetallicRoughness;
  const slots = [p?.baseColorTexture, p?.metallicRoughnessTexture, m?.normalTexture, m?.emissiveTexture, m?.occlusionTexture];
  const unique: any[] = [];
  const keys: string[] = [];
  const sets = slots.map((t) => {
    if (!t) return 0;
    const key = mapping(t).key;
    const at = keys.indexOf(key);
    if (at >= 0) return at;
    keys.push(key);
    return unique.push(t) - 1;
  });
  return { slots, sets, unique };
}

export function mapping(t: any) {
  const change = t?.extensions?.KHR_texture_transform;
  const set = change?.texCoord ?? t?.texCoord ?? 0;
  const values = [change?.offset?.[0] ?? 0, change?.offset?.[1] ?? 0, change?.scale?.[0] ?? 1, change?.scale?.[1] ?? 1, change?.rotation ?? 0];
  if (!Number.isSafeInteger(set) || set < 0 || !values.every(Number.isFinite))
    throw new Error(`Texture ${t.index} has invalid UV coordinates. Export a whole set number and finite offsets, scales and rotation.`);
  const identity = values[0] === 0 && values[1] === 0 && values[2] === 1 && values[3] === 1 && values[4] === 0;
  return { set, values, identity, key: [set, ...values].join() };
}

export function transformed(uv: Float64Array, map: ReturnType<typeof mapping>): Uint8Array {
  return call(op.textureUV, map.values, [uv.length / 2], [], [uv]).bytes;
}

function coordinates(numbers: Opened["numbers"], attributes: any, texture: any) {
  const map = mapping(texture);
  const at = attributes[`TEXCOORD_${map.set}`];
  if (at === undefined) return undefined;
  const uv = numbers(at);
  return map.identity ? uv : new Float32Array(transformed(uv, map).buffer);
}

/** glTF 2.0 primitive modes. Alternate the winding in strips. */
function triangles(order: Float64Array, mode: number) {
  if (mode === 4) return order;
  if (mode !== 5 && mode !== 6) return new Float64Array();
  const out = new Float64Array(Math.max(0, order.length - 2) * 3);
  for (let t = 0; t + 2 < order.length; t++) {
    out[3 * t] = order[mode === 6 ? 0 : t + t % 2]!;
    out[3 * t + 1] = order[mode === 6 ? t + 1 : t + 1 - t % 2]!;
    out[3 * t + 2] = order[t + 2]!;
  }
  return out;
}

/** A picture in the binary chunk or a data URI. Never follow a path outside the file. */
export function embedded(image: any, bytes: (view: number) => Uint8Array) {
  if (image?.bufferView !== undefined) return { mimeType: image.mimeType as string, bytes: bytes(image.bufferView) };
  const match = typeof image?.uri === "string" && /^data:(image\/(?:png|jpeg|webp));base64,/i.exec(image.uri);
  if (match) {
    const raw = atob(image.uri.slice(match[0].length));
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return { mimeType: match[1]!.toLowerCase(), bytes };
  }
  throw new Error(`Picture "${image?.name ?? image?.mimeType ?? "texture"}" needs to be inside the GLB. Embed the pictures when exporting.`);
}

export function imageOf(image: any, bytes: (view: number) => Uint8Array): Uint8Array {
  const data = embedded(image, bytes);
  if (data.mimeType === "image/png") return data.bytes;
  throw new Error(`Picture "${image.name ?? data.mimeType}" needs a PNG. Use prepareGlb(bytes, { decode }) before reading this GLB.`);
}

function unpack(file: Uint8Array, still: boolean, stance: Pose = {}, edit?: Editing, kept = new Map<string, Texture>(), rigid?: Map<string, Shape>): Model {
  const { json, view, numbers, roots, stands, holds, morphed, pose: posed, pull: pulled } = opened(file, stance);
  const editing = typeof stance === "function";
  const texture = (t: { index: number } | undefined, what: string): { [k: string]: Texture } => {
    if (!t) return {};
    const { source, sampler } = json.textures[t.index];
    const { magFilter, wrapS = 10497, wrapT = 10497 } = json.samplers?.[sampler] ?? {};
    const hard = magFilter === 9728;
    const wrap = (wrapS !== 10497 || wrapT !== 10497) ? [wrapS, wrapT] as const : undefined;
    const key = `${source} ${hard} ${wrap}`;
    if (!kept.has(key)) {
      const image = json.images?.[source];
      const png = imageOf(image, (at) => view(at).bytes.slice());
      kept.set(key, { name: image.name ?? `Image ${source}`, png, hard, ...(wrap && { wrap }) });
    }
    return { [what]: kept.get(key)! };
  };
  const maps: ReturnType<typeof textureMaps>[] = (json.materials ?? []).map(textureMaps);
  const looks: number[] = (json.materials ?? []).map((m: any, k: number) => {
    const pbr = m.pbrMetallicRoughness ?? {};
    const strength = m.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1;
    const base = pbr.baseColorFactor ?? [1, 1, 1, 1];
    const open = m.occlusionTexture;
    return store({
      name: m.name ?? "",
      base: base.slice(0, 3) as [number, number, number],
      rough: pbr.roughnessFactor ?? 1,
      metal: pbr.metallicFactor ?? 1,
      glow: (m.emissiveFactor ?? [0, 0, 0]).map((x: number) => x * strength) as [number, number, number],
      glass: m.alphaMode === "BLEND" ? 1 - base[3] : 0,
      double: m.doubleSided ?? false,
      ...(m.alphaMode === "MASK" ? { cut: true, cutoff: m.alphaCutoff ?? 0.5, alpha: base[3] } : m.alphaMode === "BLEND" ? { pane: true } : {}),
      ...(maps[k]!.unique.length > 1 && { separate: [maps[k]!.sets[1]!, maps[k]!.sets[2]!, maps[k]!.sets[3]!] as const }),
      ...texture(pbr.baseColorTexture, "image"),
      ...texture(m.normalTexture, "bumps"),
      ...(m.normalTexture?.scale !== undefined && { bumpScale: m.normalTexture.scale }),
      ...texture(pbr.metallicRoughnessTexture, "finish"),
      // How open each place is lies in the same picture, in red, or it is left out.
      ...(open && open.index === pbr.metallicRoughnessTexture?.index && maps[k]!.sets[4] === maps[k]!.sets[1] && (open.strength ?? 1) === 1 ? { shaded: true } : {}),
      ...texture(m.emissiveTexture, "shine"),
      ...(m.extensions?.KHR_materials_unlit ? { unlit: true } : {}),
      ...(m.extras?.line === "outline" ? { line: true } : {}),
    });
  });

  looks.forEach((id, k) => edit?.materials.set(id, k));
  // The glTF default material leaves vertex colours untinted.
  let plain: number | undefined;
  const shape = (at: number, skin?: any, on: number[] = []): Shape => {
    const co: number[] = [];
    const corners: number[] = [];
    const colors: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const others: number[] = [];
    const extra = json.meshes[at].primitives.reduce((n: number, p: any) => Math.max(n, (maps[p.material]?.unique.length ?? 0) - 1), 0);
    const mats: number[] = [];
    let bent = true;
    let painted = false;
    let mapped = false;
    const morphs: number = json.meshes[at].primitives[0]?.targets?.length ?? 0;
    const moves: number[] = [];
    const weights: number[] = [];
    const pose = posed(skin);
    const seen = new Map<string, number>();
    for (const p of json.meshes[at].primitives) {
      if ((p.mode ?? 4) < 4) continue;
      const pos = numbers(p.attributes.POSITION);
      const nor = p.attributes.NORMAL === undefined ? undefined : numbers(p.attributes.NORMAL);
      const col = p.attributes.COLOR_0 === undefined ? undefined : numbers(p.attributes.COLOR_0);
      const cw = col ? col.length / (pos.length / 3) : 0;
      const map = maps[p.material];
      const uv = coordinates(numbers, p.attributes, map?.unique[0]);
      const more = map?.unique.slice(1).map((t) => coordinates(numbers, p.attributes, t)) ?? [];
      const order = triangles(p.indices === undefined ? Float64Array.from({ length: pos.length / 3 }, (_, i) => i) : numbers(p.indices), p.mode ?? 4);
      const look = looks[p.material ?? -1] ?? (plain ??= store({ name: "", base: [1, 1, 1], rough: 1, metal: 1, glow: [0, 0, 0], glass: 0, double: false }));
      if (col) painted = true;
      if (uv) mapped = true;
      if (!nor) bent = false;
      const targets: Float64Array[] = Array.from({ length: morphs }, (_, k) => {
        const at = p.targets?.[k]?.POSITION;
        return at === undefined ? new Float64Array(pos.length) : numbers(at);
      });
      for (const [k, much] of on.entries()) {
        if (!much) continue;
        targets[k]!.forEach((x, i) => (pos[i]! += x * much));
        const lean = p.targets?.[k]?.NORMAL;
        if (nor && lean !== undefined) numbers(lean).forEach((x, i) => (nor[i]! += x * much));
      }
      const pull = pulled(p.attributes, pos.length / 3, pose.length);
      // Put every point where its bones hold it, and turn its normal and morphs along.
      if (skin)
        for (let i = 0; i < pos.length / 3; i++) {
          const by = held(pose, pull, i);
          if (!by) continue;
          const { m, all } = by;
          move(pos, i, m, all);
          for (const t of targets) move(t, i, m, all, 0);
          const way = nor && back(m);
          if (way) {
            const [x, y, z] = [nor[i * 3]!, nor[i * 3 + 1]!, nor[i * 3 + 2]!];
            const n = [0, 1, 2].map((r) => way[r]! * x + way[4 + r]! * y + way[8 + r]! * z);
            const long = Math.sqrt(n[0]! ** 2 + n[1]! ** 2 + n[2]! ** 2) || 1;
            for (let r = 0; r < 3; r++) nor[i * 3 + r] = n[r]! / long;
          }
        }
      // Vertices were split where normals or colours change. Put them back together by place, unless they move apart.
      const place = Array.from({ length: pos.length / 3 }, (_, i) => {
        const three = (a: Float64Array) => `${a[i * 3]},${a[i * 3 + 1]},${a[i * 3 + 2]}`;
        const key = [three(pos), ...targets.map(three), ...(skin ? [pull.subarray(i * pose.length, (i + 1) * pose.length).join()] : [])].join(";");
        let v = seen.get(key);
        if (v === undefined) {
          seen.set(key, (v = co.length / 3));
          co.push(pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!);
          for (const t of targets) moves.push(t[i * 3]!, t[i * 3 + 1]!, t[i * 3 + 2]!);
          for (let b = 0; b < pose.length; b++) weights.push(pull[i * pose.length + b]!);
        }
        return v;
      });
      for (let t = 0; t + 2 < order.length; t += 3) {
        const three = [order[t]!, order[t + 1]!, order[t + 2]!];
        if (three.some((i) => place[i] === undefined)) throw new Error(`Mesh "${json.meshes[at].name ?? at}" has a triangle with a missing point. Check the indices and export again.`);
        if (new Set(three.map((i) => place[i]!)).size < 3) continue;
        mats.push(look);
        for (const i of three) {
          corners.push(place[i]!);
          if (nor) normals.push(nor[i * 3]!, nor[i * 3 + 1]!, nor[i * 3 + 2]!);
          uvs.push(uv?.[i * 2] ?? 0, 1 - (uv?.[i * 2 + 1] ?? 0));
          for (let j = 0; j < extra; j++) others.push(more[j]?.[i * 2] ?? 0, 1 - (more[j]?.[i * 2 + 1] ?? 0));
          for (let k = 0; k < 3; k++) colors.push(col ? col[i * cw + k]! : 1);
          colors.push(col && cw === 4 ? col[i * cw + 3]! : 1);
        }
      }
    }
    const layer = (id: number, on: 0 | 1 | 2, width: number, mixes: boolean, data: number[]): Layer => ({ id, on, width, mixes, data: Float64Array.from(data) });
    return new Shape({
      co: Float64Array.from(co),
      starts: Int32Array.from({ length: mats.length + 1 }, (_, i) => i * 3),
      corners: Int32Array.from(corners),
      layers: [...(painted ? [layer(COLOR, 2, 4, true, colors)] : []), ...(mapped ? [layer(UV, 2, 2, true, uvs)] : []), ...(extra ? [layer(MAPS, 2, extra * 2, true, others)] : []), layer(MATERIAL, 1, 1, false, mats), ...(bent ? [layer(NORMAL, 2, 3, true, normals)] : []), ...(skin && (!still || edit) ? [layer(WEIGHT, 0, pose.length, true, weights)] : []), ...(morphs && (!still || edit) ? [layer(MORPH, 0, morphs * 3, true, moves)] : [])],
    });
  };

  // Clips and skeletons find parts by name, so those they use need one that no other part has.
  const names: string[] = json.nodes.map((n: any, at: number) => n.name ?? `Part ${at}`);
  const holders = new Map([...holds].map(([at, c]) => [c, at]));
  if (!still) {
    const taken = new Map<string, number>();
    for (const n of names) taken.set(n, (taken.get(n) ?? 0) + 1);
    const meant = new Set<number>([...(json.skins ?? []).flatMap((s: any) => s.joints), ...(json.animations ?? []).flatMap((a: any) => a.channels.map((c: any) => holders.get(c.target.node) ?? c.target.node))]);
    for (const at of [...meant].sort((a, b) => a - b)) {
      const name = names[at];
      if (name === undefined || taken.get(name) === 1) continue;
      let k = 2;
      while (taken.has(`${name} ${k}`)) k++;
      taken.set(name, taken.get(name)! - 1);
      taken.set((names[at] = `${name} ${k}`), 1);
    }
  }
  const skeletons: Skeleton[] = (still ? [] : json.skins ?? []).map((s: any, at: number) => ({ name: s.name ?? `Skeleton ${at}`, bones: s.joints.map((j: number) => names[j]) }));

  const node = (at: number): Part => {
    const n = json.nodes[at];
    const from = holds.get(at) ?? at;
    const mesh = json.nodes[from].mesh;
    const skin = json.skins?.[n.skin];
    const key = rigid && mesh !== undefined && !skin && !json.meshes[mesh].primitives.some((p: any) => p.targets?.length)
      ? mesh + ":" + looks.join(",") : undefined;
    let made = key === undefined ? undefined : rigid!.get(key);
    if (!made && mesh !== undefined) {
      made = shape(mesh, skin, still ? morphed(from) : []);
      if (key !== undefined) rigid!.set(key, made);
    }
    const parts: Part[] = (n.children ?? []).filter((c: number) => c !== holds.get(at)).map(node);
    if (still) {
      let shape = skin ? made : made?.matrix(stands[from]!);
      // A packed mesh sits on a grid of its own. The hinge belongs to the node above it.
      const m = stands[at]!;
      if (editing && shape && from !== at) shape = shape.pivot(m[3]!, m[7]!, m[11]!);
      if (edit && shape) {
        shape = editable(shape, from);
        edit.nodes.set(shape, at);
      }
      return { name: names[at]!, ...(shape && { shape }), parts };
    }
    const targets: string[] = Array.from({ length: json.meshes?.[mesh]?.primitives[0]?.targets?.length ?? 0 }, (_, k) => json.meshes[mesh].extras?.targetNames?.[k] ?? `Morph ${k}`);
    return { name: names[at]!, ...(made && { shape: from === at ? made : made.matrix(placed(own(json.nodes[from]))) }), parts, ...(skin ? { skeleton: skeletons[n.skin]!.name } : { place: own(n) }), ...(targets.length ? { morphs: targets } : {}) };
  };

  const clips = still ? [] : clipsOf(json, numbers, (at) => names[holders.get(at) ?? at]!);
  return { name: json.scenes[json.scene ?? 0].name ?? "", parts: roots.map(node), skeletons, clips };
}

export function clipsOf(json: any, numbers: Opened["numbers"], part: (node: number) => string): Clip[] {
  const WHAT = { translation: "at", rotation: "turn", scale: "scale", weights: "morphs" } as const;
  return (json.animations ?? []).map((a: any, at: number): Clip => {
    const name = a.name ?? `Clip ${at}`;
    const tracks = a.channels.filter((c: any) => c.target.node !== undefined).map(({ sampler, target }: any): Track => {
      const { input, output, interpolation } = a.samplers[sampler];
      if (interpolation && !["LINEAR", "STEP", "CUBICSPLINE"].includes(interpolation))
        throw new Error(`Clip "${name}" moves "${part(target.node)}" with ${interpolation}. Export it with straight keys.`);
      return { part: part(target.node), what: WHAT[target.path as keyof typeof WHAT], times: numbers(input), values: numbers(output), ...(interpolation === "STEP" ? { hold: true } : interpolation === "CUBICSPLINE" ? { curved: true } : {}) };
    });
    return { name, ...(a.extras?.loop === undefined ? {} : { loop: Boolean(a.extras.loop) }), ...(typeof a.extras?.speed === "number" && { speed: a.extras.speed }), ...(typeof a.extras?.layer === "string" && { layer: a.extras.layer }), ...others(a.extras), tracks };
  });
}

/** The layers that follow and move already know. A number identifies a mesh instance even if names repeat. */
function editable(shape: Shape, node: number): Shape {
  const { layers } = shape.mesh;
  const pull = layers.find((l) => l.id === WEIGHT);
  const moves = layers.find((l) => l.id === MORPH);
  if (!pull && !moves) return shape;
  let out = new Shape({ ...shape.mesh, layers: layers.filter((l) => l !== pull && l !== moves) }, shape.origin);
  if (pull) {
    let i = 0;
    out = out.follow(() => {
      const row: Record<string, number> = {};
      for (let b = 0; b < pull.width; b++, i++) if (pull.data[i]) row[`\0${node}:${b}`] = pull.data[i]!;
      return row;
    });
  }
  for (let k = 0; moves && k < moves.width; k += 3) {
    let i = k;
    while (i < moves.data.length && !moves.data[i] && !moves.data[i + 1] && !moves.data[i + 2]) i += moves.width;
    if (i >= moves.data.length) continue;
    i = k;
    out = out.morph(`\0${node}:${k / 3}`, ([x, y, z]) => {
      const at = i;
      i += moves.width;
      return [x + moves.data[at]!, y + moves.data[at + 1]!, z + moves.data[at + 2]!];
    });
  }
  return out;
}

/** The inverse of glTF linear blend skinning at rest. A joint's bind pose need not be the pose in the scene.
 * Undo the weighted matrix once per point, including for the directions of its morphs. */
export function unbind(name: string, shape: Shape, pose: Matrix[]): Shape {
  const pull = shape.mesh.layers.find((l) => l.id === WEIGHT)!;
  const moves = shape.mesh.layers.find((l) => l.id === MORPH);
  const co = shape.mesh.co.slice();
  const ways: Matrix[] = [];
  for (let i = 0; i < co.length / 3; i++) {
    const by = held(pose, pull.data, i);
    const way = by && by.m.map((x) => x / by.all);
    const inverse = way && back(way);
    if (!inverse || !way) throw new Error(`moving: the bones of "${name}" flatten point ${i} at rest. Give it a different pose before changing its mesh.`);
    ways.push(way);
    move(co, i, inverse);
    if (moves) for (let k = 0; k < moves.width / 3; k++) move(moves.data, i * moves.width / 3 + k, inverse, 1, 0);
  }
  const layers = shape.mesh.layers.map((l) => {
    if (l.id !== NORMAL) return l;
    const data = l.data.slice();
    shape.mesh.corners.forEach((v, c) => {
      const m = ways[v]!;
      const [x, y, z] = data.subarray(c * 3, c * 3 + 3);
      data.set(unit([0, 1, 2].map((a) => m[a]! * x! + m[a + 4]! * y! + m[a + 8]! * z!)), 3 * c);
    });
    return { ...l, data };
  });
  return new Shape({ ...shape.mesh, co, layers });
}

/** One object of a file as it lies there: nothing put together, nothing left out. */
export interface Surface {
  name: string;
  /** Points where they stand in the model. */
  co: Float64Array;
  /** Three points for each triangle, counter-clockwise from its front. */
  corners: number[];
  /** The material of each triangle by its place in the file, or -1. */
  looks: number[];
  /** Two numbers for each corner, from the bottom left of the picture, for the picture that gives the material its colour. */
  uvs: number[];
  /** Red, green and blue for each corner, as light, and 1 where the file paints the points: that times what tints the material's picture.
   * Only where there is any. */
  colors?: number[];
}

/** The objects of a binary glTF file, the names of its nodes that hold none, and all it says. */
export function surfaces(file: Uint8Array): { objects: Surface[]; empties: string[]; json: any; bytes(view: number): Uint8Array } {
  const { json, view, numbers, roots, stands, holds, pose: posed, pull: pulled } = opened(file);
  const bones = new Set<number>((json.skins ?? []).flatMap((s: any) => s.joints));
  // The node that holds the bones of a skeleton is the skeleton.
  const rigs = new Set<number>();
  const above: number[] = [];
  for (const [at, n] of (json.nodes ?? []).entries()) for (const c of n.children ?? []) above[c] = at;
  for (const b of bones) if (above[b] !== undefined && !bones.has(above[b]!)) rigs.add(above[b]!);
  const taken = new Set<string>();
  // Two things of one name get numbers, as they do in Blender.
  const named = (name: string) => {
    let one = name;
    for (let k = 1; taken.has(one); k++) one = `${name}.${String(k).padStart(3, "0")}`;
    taken.add(one);
    return one;
  };
  const objects: Surface[] = [];
  const empties: string[] = [];
  const visit = (at: number): void => {
    const n = json.nodes[at];
    if (n.mesh !== undefined) {
      const out: Surface = { name: named(n.name ?? json.meshes[n.mesh].name ?? `Mesh_${n.mesh}`), co: new Float64Array(), corners: [], looks: [], uvs: [] };
      const lists: Float64Array[] = [];
      let from = 0;
      const pose = posed(json.skins?.[n.skin]);
      const [a, b, c, , d, e, f, , g, h, i] = stands[at] as unknown as number[] as [number, number, number, number, number, number, number, number, number, number, number];
      // A mirrored node turns the order of the corners round.
      const mirrored = !pose.length && a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g) < 0;
      for (const p of json.meshes[n.mesh].primitives) {
        // The line around a form is no surface of it.
        if (p.attributes.POSITION === undefined || json.materials?.[p.material]?.extras?.line) continue;
        const pos = numbers(p.attributes.POSITION);
        const points = pos.length / 3;
        const pull = pulled(p.attributes, points, pose.length);
        for (let k = 0; k < points; k++) {
          const { m, all } = pose.length ? held(pose, pull, k) ?? { m: NOWHERE, all: 1 } : { m: stands[at]!, all: 1 };
          move(pos, k, m, all);
        }
        const color = json.materials?.[p.material]?.pbrMetallicRoughness?.baseColorTexture;
        const uv = coordinates(numbers, p.attributes, color);
        const painted = p.attributes.COLOR_0 === undefined ? undefined : numbers(p.attributes.COLOR_0);
        const wide = painted ? painted.length / points : 0;
        const tint: number[] = json.materials?.[p.material]?.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1];
        if ((painted || (color && tint.slice(0, 3).some((x) => x !== 1))) && !out.colors) out.colors = Array.from({ length: out.corners.length * 4 }, (_, k) => (k % 4 < 3 ? 1 : 0));
        const order = triangles(p.indices === undefined ? Float64Array.from({ length: points }, (_, k) => k) : numbers(p.indices), p.mode ?? 4);
        for (let t = 0; t + 2 < order.length; t += 3) {
          const three = [t, t + 1, t + 2];
          if (mirrored) three.reverse();
          for (const k of three.map((k) => order[k]!)) {
            out.corners.push(from + k);
            out.uvs.push(uv ? uv[k * 2]! : 0, uv ? 1 - uv[k * 2 + 1]! : 0);
            out.colors?.push(...[0, 1, 2].map((q) => tint[q]! * (painted ? painted[k * wide + q]! : 1)), painted ? 1 : 0);
          }
          out.looks.push(p.material ?? -1);
        }
        lists.push(pos);
        from += points;
      }
      out.co = new Float64Array(from * 3);
      lists.reduce((to, l) => (out.co.set(l, to), to + l.length), 0);
      if (from) objects.push(out);
    } else if (!holds.has(at) && !bones.has(at) && !rigs.has(at) && n.camera === undefined && !n.extensions?.KHR_lights_punctual) empties.push(named(n.name ?? `Node_${at}`));
    for (const c of n.children ?? []) visit(c);
  };
  for (const r of roots) visit(r);
  return { objects, empties, json, bytes: (at) => view(at).bytes };
}

/** Four columns of four, as files have them. */
const turned = (m: ArrayLike<number>): Matrix => [0, 1, 2].flatMap((r) => [m[r]!, m[4 + r]!, m[8 + r]!, m[12 + r]!]);

/** A matrix as a place, a turn and a scale. */
export function apart(m: Matrix): Place {
  const scale = [0, 1, 2].map((c) => Math.sqrt(m[c]! ** 2 + m[4 + c]! ** 2 + m[8 + c]! ** 2)) as [number, number, number];
  const [a, b, c, d, e, f, g, h, i] = [0, 1, 2].flatMap((r) => [0, 1, 2].map((k) => m[r * 4 + k]! / (scale[k] || 1))) as [number, number, number, number, number, number, number, number, number];
  // Inside out: turn the first axis round.
  const way = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g) < 0 ? -1 : 1;
  scale[0] *= way;
  const [p, q, s] = [a * way, d * way, g * way];
  const four = [1 + p - e - i, 1 - p + e - i, 1 - p - e + i, 1 + p + e + i];
  const k = four.indexOf(Math.max(...four));
  const turn = [[four[0]!, b + q, c + s, h - f], [b + q, four[1]!, f + h, c - s], [c + s, f + h, four[2]!, q - b], [h - f, c - s, q - b, four[3]!]][k]!;
  const long = Math.sqrt(turn.reduce((n, x) => n + x * x, 0));
  return { at: [m[3]!, m[7]!, m[11]!], turn: turn.map((x) => x / long) as unknown as NonNullable<Place["turn"]>, scale };
}
