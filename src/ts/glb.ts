import { call, op } from "./kernel.ts";
import { materials, type Point, type Shape, type Texture } from "./shape.ts";

/** One part of a model: a shape, or parts of its own. */
export interface Part {
  name: string;
  shape?: Shape;
  parts: Part[];
  /** Where it stands in the part it belongs to. Its shape is then taken as built around [0, 0, 0]. */
  place?: Place;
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

/** The finished model as a binary glTF file. */
export function glb(name: string, parts: Part[]): { bytes: Uint8Array; triangles: number } {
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
  const node = (part: Part): number => {
    const at = nodes.push({}) - 1;
    const made: Record<string, unknown> = { name: part.name };
    const { at: to = [0, 0, 0], turn = [0, 0, 0, 1], scale = [1, 1, 1] } = part.place ?? {};
    if (to.some((x) => x)) made["translation"] = to.map(round);
    if (turn[3] !== 1) made["rotation"] = turn.map(round);
    if (scale.some((x) => x !== 1)) made["scale"] = scale.map(round);
    if (part.shape && part.shape.mesh.corners.length) {
      const [ox, oy, oz] = part.place ? [0, 0, 0] : part.shape.origin;
      if (ox || oy || oz) made["translation"] = [ox, oy, oz].map(round);
      const shape = part.shape.at(-ox, -oy, -oz);
      const r = call(op.export, [], [], [shape.mesh]);
      const [verts, runs, colors, uvs] = [r.int(), r.int(), r.int(), r.int()] as const;
      let from = 0;
      const take = (n: number) => r.bytes.subarray(from, (from += n));
      const accessor = (bytes: Uint8Array, more: object, target = 34962) => accessors.push({ bufferView: store(bytes, target), ...more }) - 1;
      const { low, high } = shape.bounds;
      const attributes: Record<string, number> = {
        POSITION: accessor(take(verts * 12), { componentType: 5126, count: verts, type: "VEC3", min: low.map(round), max: high.map(round) }),
        NORMAL: accessor(take(verts * 12), { componentType: 5126, count: verts, type: "VEC3" }),
      };
      if (colors) attributes["COLOR_0"] = accessor(take(verts * 8), { componentType: 5123, normalized: true, count: verts, type: "VEC4" });
      if (uvs) attributes["TEXCOORD_0"] = accessor(take(verts * 8), { componentType: 5126, count: verts, type: "VEC2" });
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
      made["mesh"] = meshes.push({ name: part.name, primitives }) - 1;
    }
    if (part.parts.length) made["children"] = part.parts.map(node);
    nodes[at] = made;
    return at;
  };
  const roots = parts.map(node);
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
      name: m.name || (m.glass ? "Glass" : lit ? "Glow" : m.metal ? "Metal" : "Paint"),
      pbrMetallicRoughness: {
        ...(base.some((x) => x !== 1) ? { baseColorFactor: base } : {}),
        ...(m.image ? { baseColorTexture: texture(m.image) } : {}),
        metallicFactor: m.metal,
        roughnessFactor: round(m.rough),
        ...(m.finish ? { metallicRoughnessTexture: texture(m.finish) } : {}),
      },
      ...(m.bumps ? { normalTexture: texture(m.bumps) } : {}),
      ...(m.shine ? { emissiveTexture: texture(m.shine) } : {}),
      ...(m.glass ? { alphaMode: "BLEND" } : m.cut ? { alphaMode: "MASK", alphaCutoff: 0.5 } : {}),
      ...(m.double ? { doubleSided: true } : {}),
      ...(lit ? { emissiveFactor: m.glow.map((x) => round(x / strength)) } : {}),
      ...(strength > 1 ? { extensions: { KHR_materials_emissive_strength: { emissiveStrength: round(strength) } } } : {}),
    };
  });
  const json = {
    asset: { version: "2.0", generator: "modeler" },
    scene: 0,
    scenes: [{ name, nodes: roots }],
    nodes,
    meshes,
    materials: looks,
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
