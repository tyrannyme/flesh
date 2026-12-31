import { call, MAPS, MATERIAL, MORPH, op } from "./kernel.ts";
import { back, NOWHERE, placed, times, type Clip, type Matrix, type Skeleton } from "./rig.ts";
import { lined, materials, type Point, type Shape, type Texture } from "./shape.ts";
import { halved, shows, type Web } from "./web.ts";

/** One part of a model: a shape, or parts of its own. */
export interface Part {
  name: string;
  shape?: Shape;
  parts: Part[];
  /** Where it stands in the part it belongs to. Its shape is then taken as built around [0, 0, 0]. */
  place?: Place;
  /** The skeleton that bends its shape, whose layer WEIGHT says how much. Such a shape stands in the model, not in a part, so it has no `place`. */
  skeleton?: string;
  /** Names of the changes of form in its shape's layer MORPH. */
  morphs?: string[];
}

/** A place, a turn as a quaternion [x, y, z, w], and a scale. */
export interface Place {
  at?: Point;
  turn?: readonly [x: number, y: number, z: number, w: number];
  scale?: Point;
}

/** Blended or in squares, repeating both ways. */
const SAMPLERS = [
  { magFilter: 9729, minFilter: 9987 },
  { magFilter: 9728, minFilter: 9984 },
];
const round = (x: number) => Math.fround(x);
/** How far from the origin a model may reach, in metres. */
const FAR = 1e6;

/** Where whole numbers of 16 bits begin and how far apart they are, to hold the points of some shapes that stand around `from`, and all their
 * morphs. The step is a power of two, so that no place is rounded twice. */
function steps(shapes: { shape: Shape; from: Point }[]): { middle: Point; step: number } {
  const [low, high] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
  let reach = 0;
  for (const { shape, from } of shapes) {
    for (let a = 0; a < 3; a++) (low[a] = Math.min(low[a]!, shape.bounds.low[a]! - from[a]!)), (high[a] = Math.max(high[a]!, shape.bounds.high[a]! - from[a]!));
    for (const x of shape.mesh.layers.find((l) => l.id === MORPH)?.data ?? []) reach = Math.max(reach, Math.abs(x));
  }
  for (let a = 0; a < 3; a++) reach = Math.max(reach, (high[a]! - low[a]!) / 2);
  let step = 2 ** -40;
  // One step is left over at each end, for the middle is rounded too.
  while (step * 32766 < reach) step *= 2;
  return { middle: low.map((l, a) => round(Math.round((l + high[a]!) / 2 / step) * step)) as unknown as Point, step };
}

/** What a file is written for, besides holding the model. */
export interface Meant {
  /** Smaller pictures, and no bumps that hardly show, but for what this says. */
  web?: Web;
  /** Whole numbers instead of floats, for programs that know KHR_mesh_quantization. */
  packed?: boolean;
  /** Without the name of the tool that wrote it. */
  unsigned?: boolean;
}

/** What a game reads about a clip that has no place of its own in the format. */
const said = ({ loop, speed, layer, extras: own }: Clip) => {
  const extras = { ...(loop !== undefined && { loop }), ...(speed !== undefined && { speed }), ...(layer !== undefined && { layer }), ...own };
  return Object.keys(extras).length ? { extras } : {};
};

/** While repairing a file, append only the new meshes and tracks. All other indices still refer to the old data. */
export interface Revision {
  json: any;
  data: Uint8Array;
  nodes: Map<string, { at: number; mesh?: number; part: Part }>;
  materials: Map<number, number>;
  shifted: { sampler: { output: number }; values: Float64Array; scalar?: boolean }[];
}

/** The finished model as a binary glTF file. `smaller` says which widths were halved, and `flat` which materials lost their bumps. */
export function glb(name: string, given: Part[], { skeletons = [], clips = [], file, revision }: { skeletons?: Skeleton[]; clips?: Clip[]; file?: Uint8Array; revision?: Revision } = {}, { web, packed = false, unsigned = false }: Meant = {}): { bytes: Uint8Array; triangles: number; smaller: string[]; flat: string[] } {
  if (file) {
    if (web || packed) throw new Error("This model keeps the packing of its finished file. Leave out --web and --packed.");
    const count = (parts: Part[]): number => parts.reduce((n, p) => n + count(p.parts) + (p.shape?.mesh.corners.length ?? 0) / 3, 0);
    if (!unsigned) return { bytes: file.slice(), triangles: count(given), smaller: [], flat: [] };
    const length = new DataView(file.buffer, file.byteOffset).getUint32(12, true);
    const json = JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + length)));
    delete json.asset.generator;
    const data = file.subarray(28 + length);
    return { bytes: binary(json, [data], data.length), triangles: count(given), smaller: [], flat: [] };
  }
  const drawn = (ps: Part[]): Part[] => ps.map((p) => ({ ...p, ...(p.shape && { shape: lined(p.shape) }), parts: drawn(p.parts) }));
  const parts = drawn(given);
  const old = revision?.json;
  const views: object[] = old?.bufferViews ?? [];
  const accessors: object[] = old?.accessors ?? [];
  const chunks: Uint8Array[] = revision ? [revision.data] : [];
  let size = revision?.data.length ?? 0;
  let triangles = 0;
  const used = new Map<number, number>();
  const meshes: object[] = old?.meshes ?? [];
  const nodes: object[] = [];
  const store = (bytes: Uint8Array, target?: number, stride?: number) => {
    views.push({ buffer: 0, byteOffset: size, byteLength: bytes.length, ...(stride ? { byteStride: stride } : {}), ...(target ? { target } : {}) });
    chunks.push(bytes, new Uint8Array(-bytes.length & 3));
    size += (bytes.length + 3) & ~3;
    return views.length - 1;
  };
  const accessor = (bytes: Uint8Array, more: object, target?: number, stride?: number) => accessors.push({ bufferView: store(bytes, target, stride), ...more }) - 1;
  // Shapes that one skeleton bends share its bones' numbers, so they share their steps.
  const every = (ps: Part[]): Part[] => ps.flatMap((p) => [p, ...every(p.parts)]);
  const bent = new Map(!packed ? [] : skeletons.flatMap((s) => {
    const shapes = every(parts).flatMap((p) => (p.skeleton === s.name && p.shape?.mesh.corners.length ? [{ shape: p.shape, from: [0, 0, 0] as const }] : []));
    return shapes.length ? [[s.name, steps(shapes)] as const] : [];
  }));
  // Where the shape of a part that has morphs lies, when it has a node of its own.
  const holds = new Map<number, number>();
  // Parts by path, such as `arm.hand`, and by name, for bones and clips: undefined when two share it.
  const paths = new Map<string, { at: number; rest: Matrix; part: Part } | undefined>();
  const named = new Map<string, { at: number; rest: Matrix; part: Part } | undefined>();
  const find = (part: string, who: string, track = false) => {
    if (revision) return { ...revision.nodes.get(part)!, rest: NOWHERE };
    // A clip gives the file path even at the root. A skeleton can also name bones by their short names.
    const found = (track || part.includes(".")) && paths.has(part) ? paths.get(part) : named.get(part);
    if (found) return found;
    if (named.has(part)) throw new Error(`${who} moves "${part}", but two parts have that name. Give each its own, or say which by its path, as in "arm.hand".`);
    throw new Error(`${who} moves "${part}", which is no part of the model. Parts: ${[...named.keys()].slice(0, 12).join(", ")}.`);
  };
  // `base` is where the part stands that it hangs on, if both were built where they are in the model.
  const node = (part: Part, above: Matrix, group: string, base: Point = [0, 0, 0]): number => {
    const at = revision ? revision.nodes.get(part.name)!.mesh! : nodes.push({}) - 1;
    const rigged = part.skeleton !== undefined;
    if (rigged && part.place) throw new Error(`"${part.name}" is bent by a skeleton, so it stands in the model and takes no place of its own.`);
    const made: Record<string, unknown> = { name: part.name };
    const { at: to = [0, 0, 0], turn = [0, 0, 0, 1], scale = [1, 1, 1] } = part.place ?? {};
    // Built where it is, a shape stands at its own origin, and what has neither shape nor place stands where that does which it hangs on.
    const stands = part.place ? to : part.shape?.mesh.corners.length && !rigged ? part.shape.origin : base;
    const off = stands.map((x, a) => x - base[a]!);
    if (off.some((x) => x)) made["translation"] = off.map(round);
    // What hangs on a shape that was built where it is was built where it is, too.
    const from: Point = part.place || rigged ? [0, 0, 0] : stands;
    if (turn[3] !== 1) made["rotation"] = turn.map(round);
    if (scale.some((x) => x !== 1)) made["scale"] = scale.map(round);
    if (part.shape && part.shape.mesh.corners.length) {
      const [ox, oy, oz] = part.place || rigged ? [0, 0, 0] : part.shape.origin;
      const shape = part.shape.at(-ox, -oy, -oz);
      const grid = !packed ? undefined : bent.get(part.skeleton ?? "") ?? steps([{ shape: part.shape, from: [ox, oy, oz] }]);
      const own = shape.mesh.layers.find((l) => l.id === MATERIAL)?.data ?? [0];
      // Pixels that show end in one place exactly.
      const exact = grid !== undefined && [...new Set(own)].some((k) => materials[k]!.image?.hard);
      const r = call(op.export, [...(grid?.middle ?? [0, 0, 0]), grid?.step ?? 0], [exact ? 1 : 0], [shape.mesh]);
      const [verts, runs, colors, uvs] = [r.int(), r.int(), r.int(), r.int()] as const;
      let from = 0;
      const take = (n: number) => r.bytes.subarray(from, (from += n));
      const points = (bytes: Uint8Array, more: object, stride?: number) => accessor(bytes, { count: verts, ...more }, 34962, stride);
      // A smile moves a few points of a head: then only those are written, each with its number.
      const some = (bytes: Uint8Array, more: object, stride?: number) => {
        const each = bytes.length / verts;
        const own = (more as { componentType: number }).componentType;
        const whole = bytes.slice().buffer;
        const values = own === 5126 ? new Float32Array(whole) : own === 5122 ? new Int16Array(whole) : new Int8Array(whole);
        const wide = values.length / verts;
        const at = [...Array(verts).keys()].filter((v) => values[v * wide] || values[v * wide + 1] || values[v * wide + 2]);
        if (!at.length) at.push(0);
        const index = verts <= 256 ? Uint8Array : verts <= 65536 ? Uint16Array : Uint32Array;
        const tight = 3 * values.BYTES_PER_ELEMENT;
        if (at.length * (tight + index.BYTES_PER_ELEMENT) > bytes.length * 0.8) return points(bytes, more, stride);
        const kept = new Uint8Array(at.length * tight);
        at.forEach((v, k) => kept.set(bytes.subarray(v * each, v * each + tight), k * tight));
        return accessors.push({ count: verts, ...more, sparse: { count: at.length, indices: { bufferView: store(new Uint8Array(index.from(at).buffer)), componentType: index === Uint8Array ? 5121 : index === Uint16Array ? 5123 : 5125 }, values: { bufferView: store(kept) } } }) - 1;
      };
      for (const [k, x] of [...part.shape.bounds.low, ...part.shape.bounds.high].entries())
        // A 32-bit number is no finer than 6 cm there.
        if (!(Math.abs(x) <= FAR)) throw new Error(`"${part.name}" has a point ${Number.isNaN(x) ? "that is no number" : `at ${x} m on ${"xyz"[k % 3]}`}. A model must lie within ${FAR.toLocaleString("en")} m of the origin.`);
      const places = (as = points) => {
        const bytes = take(verts * (grid ? 8 : 12));
        // Whole numbers come in fours, of which the last is nothing.
        const all = grid ? new Int16Array(bytes.slice().buffer) : new Float32Array(bytes.slice().buffer);
        const [min, max] = [[all[0]!, all[1]!, all[2]!], [all[0]!, all[1]!, all[2]!]];
        for (let i = 0; i < all.length; i += grid ? 4 : 3) for (let k = 0; k < 3; k++) (min[k] = Math.min(min[k]!, all[i + k]!)), (max[k] = Math.max(max[k]!, all[i + k]!));
        return as(bytes, { componentType: grid ? 5122 : 5126, type: "VEC3", min, max }, grid && 8);
      };
      const ways = (small: boolean, as = points) => (small ? as(take(verts * 4), { componentType: 5120, normalized: true, type: "VEC3" }, 4) : as(take(verts * 12), { componentType: 5126, type: "VEC3" }));
      const attributes: Record<string, number> = { POSITION: places(), NORMAL: ways(!!grid) };
      if (colors) attributes["COLOR_0"] = points(take(verts * 8), { componentType: 5123, normalized: true, type: "VEC4" });
      if (uvs) attributes["TEXCOORD_0"] = uvs === 2 ? points(take(verts * 4), { componentType: 5123, normalized: true, type: "VEC2" }) : points(take(verts * 8), { componentType: 5126, type: "VEC2" });
      const extra = (shape.mesh.layers.find((l) => l.id === MAPS)?.width ?? 0) / 2;
      for (let k = 1; k <= extra; k++) attributes[`TEXCOORD_${k}`] = points(take(verts * 8), { componentType: 5126, type: "VEC2" });
      const primitives: object[] = [];
      for (let m = 0; m < runs; m++) {
        const count = r.int();
        const wide = take(count * 4);
        if (!count) continue;
        triangles += count / 3;
        const small = verts <= 65535;
        const indices = small ? new Uint8Array(Uint16Array.from(new Uint32Array(wide.slice().buffer)).buffer) : wide;
        const kept = revision?.materials.get(m);
        if (kept === undefined && !used.has(m)) used.set(m, (old?.materials?.length ?? 0) + used.size);
        primitives.push({
          attributes,
          indices: accessor(indices, { componentType: small ? 5123 : 5125, count, type: "SCALAR" }, 34963),
          material: kept ?? used.get(m),
        });
      }
      const [bones, loose, morphs] = [r.int(), r.int(), r.int()] as const;
      if (rigged) {
        const wanted = skeletons.find((s) => s.name === part.skeleton);
        if (!wanted) throw new Error(`"${part.name}" is bent by "${part.skeleton}", which is no skeleton of the model.`);
        if (bones !== wanted.bones.length) throw new Error(`"${part.name}" has weights for ${bones} bones, but "${wanted.name}" has ${wanted.bones.length}.`);
        if (loose) throw new Error(`No bone of "${wanted.name}" moves ${loose} of the points of "${part.name}". Give every point a weight.`);
        made["skin"] = skeletons.indexOf(wanted);
      }
      if (bones) {
        const few = !!grid && bones <= 256;
        const [joints, weights] = [take(verts * (few ? 4 : 8)), take(verts * (grid ? 4 : 16))];
        if (rigged) {
          attributes["JOINTS_0"] = points(joints, { componentType: few ? 5121 : 5123, type: "VEC4" });
          attributes["WEIGHTS_0"] = points(weights, grid ? { componentType: 5121, normalized: true, type: "VEC4" } : { componentType: 5126, type: "VEC4" });
        }
      }
      const keys = part.morphs ?? [];
      if (keys.length !== morphs) throw new Error(`"${part.name}" has ${morphs} morphs and ${keys.length} names for them.`);
      const targets = keys.map(() => ({ POSITION: places(web || packed ? some : points), NORMAL: ways(r.int() !== 0, web || packed ? some : points) }));
      if (keys.length) for (const p of primitives) (p as Record<string, unknown>)["targets"] = targets;
      const mesh = meshes.push({ name: part.name, primitives, ...(keys.length ? { weights: keys.map(() => 0), extras: { targetNames: keys } } : {}) }) - 1;
      // Its steps are the scale of a node of its own, so that nothing else in the part is scaled. Bones carry theirs.
      if (grid && !rigged) {
        const { middle, step } = grid;
        holds.set(at, nodes.push({ mesh, ...(middle.some((x) => x) ? { translation: middle } : {}), scale: [step, step, step] }) - 1);
      } else made["mesh"] = mesh;
    }
    if (revision) {
      const target = old.nodes[at];
      const before = old.meshes[target.mesh];
      const after = old.meshes[made["mesh"] as number];
      if (before) {
        if (before.name !== undefined) after.name = before.name;
        if (before.extras) after.extras = { ...before.extras, ...after.extras };
        if (before.weights) after.weights.splice(0, before.weights.length, ...before.weights);
      }
      target.mesh = made["mesh"];
      return at;
    }
    // Where it really stands: what the file says, as the file rounds it.
    const written = made as { translation?: Point; rotation?: Place["turn"]; scale?: Point };
    const rest = times(above, placed({ ...(written.translation && { at: written.translation }), ...(written.rotation && { turn: written.rotation }), ...(written.scale && { scale: written.scale }) }));
    named.set(part.name, named.has(part.name) ? undefined : { at, rest, part });
    const path = group + part.name;
    paths.set(path, paths.has(path) ? undefined : { at, rest, part });
    const inside = [...(holds.has(at) ? [holds.get(at)!] : []), ...part.parts.map((p) => node(p, rest, `${path}.`, from))];
    if (inside.length) made["children"] = inside;
    nodes[at] = made;
    return at;
  };
  const roots = parts.map((p) => node(p, NOWHERE, ""));
  const floats = (from: ArrayLike<number>) => new Uint8Array(Float32Array.from(from).buffer);
  for (const { sampler, values, scalar } of revision?.shifted ?? [])
    sampler.output = accessor(floats(values), { componentType: 5126, count: scalar ? values.length : values.length / 3, type: scalar ? "SCALAR" : "VEC3" });
  const skins = revision ? [] : skeletons.map(({ name: skeleton, bones }) => {
    const who = `Skeleton "${skeleton}"`;
    if (!bones.length) throw new Error(`${who} has no bones.`);
    const binds = bones.flatMap((bone) => {
      const way = back(find(bone, who).rest);
      if (!way) throw new Error(`Bone "${bone}" is scaled to nothing, so nothing can follow it. Give it a scale.`);
      const grid = bent.get(skeleton);
      const to = grid ? times(way, placed({ at: grid.middle, scale: [grid.step, grid.step, grid.step] })) : way;
      return [0, 1, 2, 3].flatMap((c) => [to[c]!, to[4 + c]!, to[8 + c]!, c === 3 ? 1 : 0]);
    });
    return { name: skeleton, joints: bones.map((bone) => find(bone, who).at), inverseBindMatrices: accessor(floats(binds), { componentType: 5126, count: bones.length, type: "MAT4" }) };
  });
  const PATHS = { at: ["translation", 3, "VEC3"], turn: ["rotation", 4, "VEC4"], scale: ["scale", 3, "VEC3"], morphs: ["weights", 0, "SCALAR"] } as const;
  const animations = clips.map((clip) => {
    const who = `Clip "${clip.name}"`;
    const samplers: object[] = [];
    // Tracks often share their times.
    const inputs = new Map<string, number>();
    const channels = clip.tracks.map((track) => {
      const { at, part } = find(track.part, who, true);
      const mesh = revision?.nodes.get(track.part)?.mesh ?? holds.get(at) ?? at;
      const [path, size, type] = PATHS[track.what];
      const curved = "curved" in track && track.curved === true;
      const wide = (size || part.morphs?.length || 0) * (curved ? 3 : 1);
      const seconds = Float32Array.from(track.times);
      const said = `${who}, ${track.what} of "${track.part}"`;
      if (!wide) throw new Error(`${said}: that part has no morphs.`);
      if (!seconds.length || track.values.length !== seconds.length * wide) throw new Error(`${said}: ${seconds.length} keys need ${seconds.length * wide} numbers, not ${track.values.length}.`);
      if (!(seconds[0]! >= 0) || seconds.some((t, i) => i > 0 && !(t > seconds[i - 1]!))) throw new Error(`${said}: times must start at 0 or later, and each must be later than the one before.`);
      const values = Float64Array.from(track.values);
      if (values.some((v) => !Number.isFinite(v))) throw new Error(`${said}: a value is not a number.`);
      if (track.what === "turn" && !curved)
        for (let i = 0; i < values.length; i += 4) {
          const long = Math.sqrt(values[i]! ** 2 + values[i + 1]! ** 2 + values[i + 2]! ** 2 + values[i + 3]! ** 2);
          if (!long) throw new Error(`${said}: a turn can't be [0, 0, 0, 0]. For none, write [0, 0, 0, 1].`);
          for (let k = 0; k < 4; k++) values[i + k] = values[i + k]! / long;
        }
      const key = seconds.join();
      if (!inputs.has(key)) inputs.set(key, accessor(floats(seconds), { componentType: 5126, count: seconds.length, type: "SCALAR", min: [seconds[0]!], max: [seconds[seconds.length - 1]!] }));
      const turns = packed && track.what === "turn" && !curved;
      const output = accessor(turns ? new Uint8Array(Int16Array.from(values, (x) => Math.round(x * 32767)).buffer) : floats(values), { componentType: turns ? 5122 : 5126, ...(turns ? { normalized: true } : {}), count: size ? values.length / size : values.length, type });
      return { sampler: samplers.push({ input: inputs.get(key)!, output, interpolation: curved ? "CUBICSPLINE" : track.hold ? "STEP" : "LINEAR" }) - 1, target: { node: track.what === "morphs" ? mesh : at, path } };
    });
    if (!channels.length) throw new Error(`${who} moves nothing. Give it a track, or leave it out.`);
    return { name: clip.name, samplers, channels, ...said(clip) };
  });
  const images: { image: object; sampler: number }[] = [];
  const samplers: { magFilter: number; minFilter: number; wrapS?: number; wrapT?: number }[] = [...SAMPLERS];
  const kept = new Map<Texture, number>();
  const smaller = new Set<string>();
  const texture = (t: Texture, what: 0 | 1 | 2) => {
    if (!kept.has(t)) {
      const half = web && web.half !== false ? halved(t, what) : undefined;
      if (half) smaller.add(`${half.from} → ${half.to}`);
      kept.set(t, images.length);
      let sampler = t.hard ? 1 : 0;
      if (t.wrap) {
        const [wrapS, wrapT] = t.wrap;
        const filter = SAMPLERS[sampler]!;
        sampler = samplers.findIndex((s) => s.magFilter === filter.magFilter && s.wrapS === wrapS && s.wrapT === wrapT);
        if (sampler < 0) sampler = samplers.push({ ...filter, wrapS, wrapT }) - 1;
      }
      images.push({ image: { name: t.name, mimeType: "image/png", bufferView: store(half?.png ?? t.png) }, sampler });
    }
    return { index: (old?.textures?.length ?? 0) + kept.get(t)! };
  };
  const flat = new Set<string>();
  const looks = [...used.keys()].map((k) => {
    const m = materials[k]!;
    const mapped = (t: Texture, what: 0 | 1 | 2) => {
      const set = m.separate?.[what === 0 ? 2 : what - 1];
      return { ...texture(t, what), ...(set && { texCoord: set }) };
    };
    const lit = m.glow.some((x) => x > 0);
    const strength = Math.max(1, ...m.glow);
    const base = [...m.base, m.alpha ?? (1 - m.glass)].map(round);
    const called = m.name || (m.glass ? "Glass" : lit ? "Glow" : m.metal && !m.finish ? "Metal" : "Paint");
    const bumps = m.bumps && (!web || (web.bumps ?? shows(m.bumps)));
    if (m.bumps && !bumps) flat.add(called);
    return {
      name: called,
      pbrMetallicRoughness: {
        ...(base.some((x) => x !== 1) ? { baseColorFactor: base } : {}),
        ...(m.image ? { baseColorTexture: texture(m.image, 0) } : {}),
        metallicFactor: m.metal,
        roughnessFactor: round(m.rough),
        ...(m.finish ? { metallicRoughnessTexture: mapped(m.finish, 1) } : {}),
      },
      ...(bumps ? { normalTexture: { ...mapped(m.bumps!, 2), scale: m.bumpScale } } : {}),
      ...(m.finish && m.shaded ? { occlusionTexture: mapped(m.finish, 1) } : {}),
      ...(m.shine ? { emissiveTexture: mapped(m.shine, 0) } : {}),
      ...(m.glass || m.pane ? { alphaMode: "BLEND" } : m.cut ? { alphaMode: "MASK", alphaCutoff: m.cutoff ?? 0.5 } : {}),
      ...(m.double ? { doubleSided: true } : {}),
      ...(lit ? { emissiveFactor: m.glow.map((x) => round(x / strength)) } : {}),
      ...(strength > 1 || m.unlit ? { extensions: { ...(strength > 1 && { KHR_materials_emissive_strength: { emissiveStrength: round(strength) } }), ...(m.unlit && { KHR_materials_unlit: {} }) } } : {}),
      ...(m.line ? { extras: { line: "outline" } } : {}),
    };
  });
  const likes = [...used.keys()].some((k) => Math.max(...materials[k]!.glow) > 1) ? ["KHR_materials_emissive_strength"] : [];
  if ([...used.keys()].some((k) => materials[k]!.unlit)) likes.push("KHR_materials_unlit");
  const needs = packed && meshes.length ? ["KHR_mesh_quantization"] : [];
  if (revision) {
    if (animations.length) (old.animations ??= []).push(...animations);
    if (looks.length) (old.materials ??= []).push(...looks);
    if (images.length) {
      const base = old.images?.length ?? 0, offset = old.samplers?.length ?? 0;
      (old.textures ??= []).push(...images.map(({ sampler }, k) => ({ sampler: offset + sampler, source: base + k })));
      (old.images ??= []).push(...images.map(({ image }) => image));
      (old.samplers ??= []).push(...samplers);
    }
    if (likes.length) old.extensionsUsed = [...new Set([...(old.extensionsUsed ?? []), ...likes])];
    old.buffers[0].byteLength = size;
    return { bytes: revised(old, chunks, size), triangles, smaller: [], flat: [] };
  }
  const json = {
    asset: { version: "2.0", ...(!unsigned && { generator: "flesh" }) },
    scene: 0,
    scenes: [{ name, nodes: roots }],
    nodes,
    meshes,
    materials: looks,
    ...(skins.length ? { skins } : {}),
    ...(animations.length ? { animations } : {}),
    ...(images.length ? { textures: images.map(({ sampler }, source) => ({ sampler, source })), images: images.map(({ image }) => image), samplers } : {}),
    ...(needs.length + likes.length ? { extensionsUsed: [...likes, ...needs] } : {}),
    ...(needs.length ? { extensionsRequired: needs } : {}),
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: size }],
  };
  return { bytes: binary(json, chunks, size), triangles, smaller: [...smaller], flat: [...flat] };
}

/** A second repair should not keep a second copy of the mesh or of a replaced clip. Trace the
 * glTF references in file order. An unfamiliar extension might hold indices of its own. */
export function revised(doc: any, chunks: Uint8Array[], size: number): Uint8Array {
  if (doc.extensionsUsed?.some((key: string) => !key.startsWith("KHR_materials_") && !["KHR_mesh_quantization", "KHR_texture_transform", "EXT_texture_webp", "KHR_lights_punctual", "OMI_physics_body", "OMI_physics_shape"].includes(key)))
    return binary(doc, chunks, size);
  type Ref = [object: any, key: string];
  function keep(table: any[], refs: Ref[]) {
    // Several primitives can have the very same attributes object.
    const indices = refs.map(([object, key]) => object[key]);
    const used = new Set(indices);
    const remap = new Map<number, number>();
    const kept = table.filter((_, i) => {
      if (!used.has(i)) return false;
      remap.set(i, remap.size);
      return true;
    });
    refs.forEach(([object, key], i) => { object[key] = remap.get(indices[i]); });
    return kept;
  }
  const meshes: Ref[] = [], accessors: Ref[] = [], views: Ref[] = [];
  for (const node of doc.nodes) if (node.mesh !== undefined) meshes.push([node, "mesh"]);
  for (const shape of doc.extensions?.OMI_physics_shape?.shapes ?? []) {
    const body = shape[shape.type];
    if (body?.mesh !== undefined) meshes.push([body, "mesh"]);
  }
  doc.meshes = keep(doc.meshes, meshes);
  const materials: Ref[] = [], textures: Ref[] = [], samplers: Ref[] = [], images: Ref[] = [];
  for (const mesh of doc.meshes) for (const p of mesh.primitives) {
    if (p.material !== undefined) materials.push([p, "material"]);
    if (p.indices !== undefined) accessors.push([p, "indices"]);
    for (const a of [p.attributes, ...(p.targets ?? [])]) for (const key of Object.keys(a)) accessors.push([a, key]);
  }
  for (const s of doc.skins ?? []) if (s.inverseBindMatrices !== undefined) accessors.push([s, "inverseBindMatrices"]);
  for (const a of doc.animations ?? []) for (const s of a.samplers) accessors.push([s, "input"], [s, "output"]);
  doc.accessors = keep(doc.accessors, accessors);
  for (const a of doc.accessors) {
    if (a.bufferView !== undefined) views.push([a, "bufferView"]);
    if (a.sparse) views.push([a.sparse.indices, "bufferView"], [a.sparse.values, "bufferView"]);
  }
  function trim(key: string, refs: Ref[]) {
    if (refs.length) doc[key] = keep(doc[key], refs);
    else delete doc[key];
  }
  trim("materials", materials);
  function slots(obj: any) {
    for (const key of Object.keys(obj)) {
      if (key.endsWith("Texture") && obj[key]?.index !== undefined) textures.push([obj[key], "index"]);
    }
  }
  for (const m of doc.materials ?? []) {
    slots(m);
    if (m.pbrMetallicRoughness) slots(m.pbrMetallicRoughness);
    for (const ext of Object.values(m.extensions ?? {})) slots(ext);
  }
  trim("textures", textures);
  for (const t of doc.textures ?? []) {
    if (t.sampler !== undefined) samplers.push([t, "sampler"]);
    if (t.source !== undefined) images.push([t, "source"]);
    if (t.extensions?.EXT_texture_webp) images.push([t.extensions.EXT_texture_webp, "source"]);
  }
  trim("samplers", samplers);
  trim("images", images);
  for (const image of doc.images ?? []) if (image.bufferView !== undefined) views.push([image, "bufferView"]);
  doc.bufferViews = keep(doc.bufferViews, views);
  const data = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) data.set(chunk, offset), offset += chunk.length;
  const kept: Uint8Array[] = [];
  offset = 0;
  for (const view of doc.bufferViews) {
    const start = view.byteOffset ?? 0;
    if (start + view.byteLength > size) throw new Error("moving: a buffer view runs past the end of the GLB. Export the file again.");
    kept.push(data.subarray(start, start + view.byteLength), new Uint8Array(-view.byteLength & 3));
    view.byteOffset = offset;
    offset += (view.byteLength + 3) & ~3;
  }
  doc.buffers[0].byteLength = offset;
  return binary(doc, kept, offset);
}

export function binary(json: object, chunks: Uint8Array[], size: number): Uint8Array {
  const text = new TextEncoder().encode(JSON.stringify(json));
  const textSize = (text.length + 3) & ~3;
  const out = new Uint8Array(12 + 8 + textSize + 8 + size);
  const head = new DataView(out.buffer);
  head.setUint32(0, 0x46546c67, true);
  head.setUint32(4, 2, true);
  head.setUint32(8, out.length, true);
  head.setUint32(12, textSize, true);
  head.setUint32(16, 0x4e4f534a, true);
  out.fill(32, 20, 20 + textSize);
  out.set(text, 20);
  let at = 20 + textSize;
  head.setUint32(at, size, true);
  head.setUint32(at + 4, 0x004e4942, true);
  at += 8;
  for (const c of chunks) out.set(c, at), (at += c.length);
  return out;
}
