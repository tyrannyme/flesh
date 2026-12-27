import { call, op } from "./kernel.ts";
import { back, NOWHERE, placed, times, type Clip, type Matrix, type Skeleton } from "./rig.ts";
import { materials, type Point, type Shape, type Texture } from "./shape.ts";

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

/** The finished model as a binary glTF file. */
export function glb(name: string, parts: Part[], { skeletons = [], clips = [] }: { skeletons?: Skeleton[]; clips?: Clip[] } = {}): { bytes: Uint8Array; triangles: number } {
  const views: object[] = [];
  const accessors: object[] = [];
  const chunks: Uint8Array[] = [];
  let size = 0;
  let triangles = 0;
  const used = new Map<number, number>();
  const meshes: object[] = [];
  const nodes: object[] = [];
  const store = (bytes: Uint8Array, target?: number) => {
    views.push({ buffer: 0, byteOffset: size, byteLength: bytes.length, ...(target ? { target } : {}) });
    chunks.push(bytes, new Uint8Array(-bytes.length & 3));
    size += (bytes.length + 3) & ~3;
    return views.length - 1;
  };
  const accessor = (bytes: Uint8Array, more: object, target?: number) => accessors.push({ bufferView: store(bytes, target), ...more }) - 1;
  // Parts by path, such as `arm.hand`, and by name, for bones and clips: undefined when two share it.
  const paths = new Map<string, { at: number; rest: Matrix; part: Part } | undefined>();
  const named = new Map<string, { at: number; rest: Matrix; part: Part } | undefined>();
  const find = (part: string, who: string) => {
    const found = paths.get(part) ?? named.get(part);
    if (found) return found;
    if (named.has(part)) throw new Error(`${who} moves "${part}", but two parts have that name. Give each its own, or say which by its path, as in "arm.hand".`);
    throw new Error(`${who} moves "${part}", which is no part of the model. Parts: ${[...named.keys()].slice(0, 12).join(", ")}.`);
  };
  const node = (part: Part, above: Matrix, group: string): number => {
    const at = nodes.push({}) - 1;
    const rigged = part.skeleton !== undefined;
    if (rigged && part.place) throw new Error(`"${part.name}" is bent by a skeleton, so it stands in the model and takes no place of its own.`);
    const made: Record<string, unknown> = { name: part.name };
    const { at: to = [0, 0, 0], turn = [0, 0, 0, 1], scale = [1, 1, 1] } = part.place ?? {};
    if (to.some((x) => x)) made["translation"] = to.map(round);
    if (turn[3] !== 1) made["rotation"] = turn.map(round);
    if (scale.some((x) => x !== 1)) made["scale"] = scale.map(round);
    if (part.shape && part.shape.mesh.corners.length) {
      const [ox, oy, oz] = part.place || rigged ? [0, 0, 0] : part.shape.origin;
      if (ox || oy || oz) made["translation"] = [ox, oy, oz].map(round);
      const shape = part.shape.at(-ox, -oy, -oz);
      const r = call(op.export, [], [], [shape.mesh]);
      const [verts, runs, colors, uvs] = [r.int(), r.int(), r.int(), r.int()] as const;
      let from = 0;
      const take = (n: number) => r.bytes.subarray(from, (from += n));
      const points = (bytes: Uint8Array, more: object) => accessor(bytes, { count: verts, ...more }, 34962);
      const places = take(verts * 12);
      const [low, high] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
      new Float32Array(places.slice().buffer).forEach((x, k) => {
        // A 32-bit number is no finer than 6 cm there.
        if (!(Math.abs(x) <= FAR)) throw new Error(`"${part.name}" has a point ${Number.isNaN(x) ? "that is no number" : `at ${x} m on ${"xyz"[k % 3]}`}. A model must lie within ${FAR.toLocaleString("en")} m of the origin.`);
        low[k % 3] = Math.min(low[k % 3]!, x);
        high[k % 3] = Math.max(high[k % 3]!, x);
      });
      const attributes: Record<string, number> = {
        POSITION: points(places, { componentType: 5126, type: "VEC3", min: low, max: high }),
        NORMAL: points(take(verts * 12), { componentType: 5126, type: "VEC3" }),
      };
      if (colors) attributes["COLOR_0"] = points(take(verts * 8), { componentType: 5123, normalized: true, type: "VEC4" });
      if (uvs) attributes["TEXCOORD_0"] = points(take(verts * 8), { componentType: 5126, type: "VEC2" });
      const primitives: object[] = [];
      for (let m = 0; m < runs; m++) {
        const count = r.int();
        const wide = take(count * 4);
        if (!count) continue;
        triangles += count / 3;
        const small = verts <= 65535;
        const indices = small ? new Uint8Array(Uint16Array.from(new Uint32Array(wide.slice().buffer)).buffer) : wide;
        if (!used.has(m)) used.set(m, used.size);
        primitives.push({
          attributes,
          indices: accessor(indices, { componentType: small ? 5123 : 5125, count, type: "SCALAR" }, 34963),
          material: used.get(m),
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
        const [joints, weights] = [take(verts * 8), take(verts * 16)];
        if (rigged) {
          attributes["JOINTS_0"] = points(joints, { componentType: 5123, type: "VEC4" });
          attributes["WEIGHTS_0"] = points(weights, { componentType: 5126, type: "VEC4" });
        }
      }
      const keys = part.morphs ?? [];
      if (keys.length !== morphs) throw new Error(`"${part.name}" has ${morphs} morphs and ${keys.length} names for them.`);
      const targets = keys.map(() => {
        const moves = take(verts * 12);
        const all = new Float32Array(moves.slice().buffer);
        const [min, max] = [[0, 1, 2].map((k) => all[k]!), [0, 1, 2].map((k) => all[k]!)];
        for (let i = 0; i < all.length; i++) (min[i % 3] = Math.min(min[i % 3]!, all[i]!)), (max[i % 3] = Math.max(max[i % 3]!, all[i]!));
        return {
          POSITION: points(moves, { componentType: 5126, type: "VEC3", min, max }),
          NORMAL: points(take(verts * 12), { componentType: 5126, type: "VEC3" }),
        };
      });
      if (keys.length) for (const p of primitives) (p as Record<string, unknown>)["targets"] = targets;
      made["mesh"] = meshes.push({ name: part.name, primitives, ...(keys.length ? { weights: keys.map(() => 0), extras: { targetNames: keys } } : {}) }) - 1;
    }
    // Where it really stands: what the file says, as the file rounds it.
    const written = made as { translation?: Point; rotation?: Place["turn"]; scale?: Point };
    const rest = times(above, placed({ ...(written.translation && { at: written.translation }), ...(written.rotation && { turn: written.rotation }), ...(written.scale && { scale: written.scale }) }));
    named.set(part.name, named.has(part.name) ? undefined : { at, rest, part });
    const path = group + part.name;
    if (group) paths.set(path, paths.has(path) ? undefined : { at, rest, part });
    if (part.parts.length) made["children"] = part.parts.map((p) => node(p, rest, `${path}.`));
    nodes[at] = made;
    return at;
  };
  const roots = parts.map((p) => node(p, NOWHERE, ""));
  const floats = (from: ArrayLike<number>) => new Uint8Array(Float32Array.from(from).buffer);
  const skins = skeletons.map(({ name: skeleton, bones }) => {
    const who = `Skeleton "${skeleton}"`;
    if (!bones.length) throw new Error(`${who} has no bones.`);
    const binds = bones.flatMap((bone) => {
      const way = back(find(bone, who).rest);
      if (!way) throw new Error(`Bone "${bone}" is scaled to nothing, so nothing can follow it. Give it a scale.`);
      return [0, 1, 2, 3].flatMap((c) => [way[c]!, way[4 + c]!, way[8 + c]!, c === 3 ? 1 : 0]);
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
      const { at, part } = find(track.part, who);
      const [path, size, type] = PATHS[track.what];
      const wide = size || part.morphs?.length || 0;
      const seconds = Float32Array.from(track.times);
      const said = `${who}, ${track.what} of "${track.part}"`;
      if (!wide) throw new Error(`${said}: that part has no morphs.`);
      if (!seconds.length || track.values.length !== seconds.length * wide) throw new Error(`${said}: ${seconds.length} keys need ${seconds.length * wide} numbers, not ${track.values.length}.`);
      if (!(seconds[0]! >= 0) || seconds.some((t, i) => i > 0 && !(t > seconds[i - 1]!))) throw new Error(`${said}: times must start at 0 or later, and each must be later than the one before.`);
      const values = Float64Array.from(track.values);
      if (values.some((v) => !Number.isFinite(v))) throw new Error(`${said}: a value is not a number.`);
      if (track.what === "turn")
        for (let i = 0; i < values.length; i += 4) {
          const long = Math.sqrt(values[i]! ** 2 + values[i + 1]! ** 2 + values[i + 2]! ** 2 + values[i + 3]! ** 2);
          if (!long) throw new Error(`${said}: a turn can't be [0, 0, 0, 0]. For none, write [0, 0, 0, 1].`);
          for (let k = 0; k < 4; k++) values[i + k] = values[i + k]! / long;
        }
      const key = seconds.join();
      if (!inputs.has(key)) inputs.set(key, accessor(floats(seconds), { componentType: 5126, count: seconds.length, type: "SCALAR", min: [seconds[0]!], max: [seconds[seconds.length - 1]!] }));
      const output = accessor(floats(values), { componentType: 5126, count: size ? seconds.length : values.length, type });
      return { sampler: samplers.push({ input: inputs.get(key)!, output, interpolation: track.hold ? "STEP" : "LINEAR" }) - 1, target: { node: at, path } };
    });
    if (!channels.length) throw new Error(`${who} moves nothing. Give it a track, or leave it out.`);
    return { name: clip.name, samplers, channels, ...(clip.loop === undefined ? {} : { extras: { loop: clip.loop } }) };
  });
  const images: { image: object; sampler: number }[] = [];
  const kept = new Map<Texture, number>();
  const texture = (t: Texture) => {
    if (!kept.has(t)) {
      kept.set(t, images.length);
      images.push({ image: { name: t.name, mimeType: "image/png", bufferView: store(t.png) }, sampler: t.hard ? 1 : 0 });
    }
    return { index: kept.get(t)! };
  };
  const looks = [...used.keys()].map((k) => {
    const m = materials[k]!;
    const lit = m.glow.some((x) => x > 0);
    const strength = Math.max(1, ...m.glow);
    const base = [...m.base, 1 - m.glass].map(round);
    return {
      name: m.name || (m.glass ? "Glass" : lit ? "Glow" : m.metal && !m.finish ? "Metal" : "Paint"),
      pbrMetallicRoughness: {
        ...(base.some((x) => x !== 1) ? { baseColorFactor: base } : {}),
        ...(m.image ? { baseColorTexture: texture(m.image) } : {}),
        metallicFactor: m.metal,
        roughnessFactor: round(m.rough),
        ...(m.finish ? { metallicRoughnessTexture: texture(m.finish) } : {}),
      },
      ...(m.bumps ? { normalTexture: texture(m.bumps) } : {}),
      ...(m.finish && m.shaded ? { occlusionTexture: texture(m.finish) } : {}),
      ...(m.shine ? { emissiveTexture: texture(m.shine) } : {}),
      ...(m.glass || m.pane ? { alphaMode: "BLEND" } : m.cut ? { alphaMode: "MASK", alphaCutoff: 0.5 } : {}),
      ...(m.double ? { doubleSided: true } : {}),
      ...(lit ? { emissiveFactor: m.glow.map((x) => round(x / strength)) } : {}),
      ...(strength > 1 ? { extensions: { KHR_materials_emissive_strength: { emissiveStrength: round(strength) } } } : {}),
    };
  });
  const json = {
    asset: { version: "2.0", generator: "flesh" },
    scene: 0,
    scenes: [{ name, nodes: roots }],
    nodes,
    meshes,
    materials: looks,
    ...(skins.length ? { skins } : {}),
    ...(animations.length ? { animations } : {}),
    ...(images.length ? { textures: images.map(({ sampler }, source) => ({ sampler, source })), images: images.map(({ image }) => image), samplers: SAMPLERS } : {}),
    ...([...used.keys()].some((k) => Math.max(...materials[k]!.glow) > 1) ? { extensionsUsed: ["KHR_materials_emissive_strength"] } : {}),
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: size }],
  };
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
  return { bytes: out, triangles };
}
