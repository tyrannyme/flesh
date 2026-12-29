import { read } from "./read.ts";
import type { Part } from "./glb.ts";
import type { Shape } from "./shape.ts";

// The keys remain just the shapes. Only moving, given this same object, needs the file behind them.
export const saved = new WeakMap<object, Uint8Array>();

/** The shapes of a GLB by node name. Give the result to moving to keep the rest of the file. */
export function model(file: Uint8Array, { clip, at }: { clip?: string; at?: number } = {}): Record<string, Shape> {
  if (!(file instanceof Uint8Array)) throw new Error("model: give it the bytes of a GLB, as in model(readFileSync(file)).");
  if (at !== undefined && (clip === undefined || !Number.isFinite(at) || at < 0))
    throw new Error('model: give a clip and a second from 0 up, as in { clip: "walk", at: 0.5 }.');
  const pose = (doc: any) => {
    const names: string[] = (doc.animations ?? []).map((a: { name?: string }, k: number) => a.name ?? `Clip ${k}`);
    const index = clip === undefined ? undefined : names.indexOf(clip);
    if (index === -1) throw new Error(`There is no clip "${clip}". ${names.length ? "Choose from " + names.join(", ") + "." : "Leave out the clip to use the rest pose."}`);
    if (clip !== undefined && names.lastIndexOf(clip) !== index) throw new Error(`More than one clip is called "${clip}". Give them different names first.`);
    if (index !== undefined && at !== undefined) {
      const end = Math.max(...doc.animations[index].samplers.map((s: { input: number }) => doc.accessors[s.input].max?.[0] ?? Infinity));
      if (at > end + 1e-6) throw new Error(`Clip "${clip}" ends at ${end} s. Choose a second from 0 to ${end}.`);
    }
    const needed = (doc.extensionsRequired ?? []).find((s: string) => !["KHR_materials_unlit", "KHR_materials_emissive_strength", "KHR_mesh_quantization"].includes(s));
    if (needed) throw new Error(`The file needs ${needed}. Export a plain GLB without that extension.`);
    for (const image of doc.images ?? []) if (image.bufferView === undefined || image.mimeType !== "image/png")
      throw new Error(`Picture "${image.name ?? image.uri ?? image.mimeType}" needs to be a PNG inside the GLB. Embed the pictures when exporting.`);
    for (const m of doc.materials ?? []) {
      const p = m.pbrMetallicRoughness;
      const maps = [p?.baseColorTexture, p?.metallicRoughnessTexture, m.normalTexture, m.emissiveTexture, m.occlusionTexture].filter(Boolean);
      if (maps.some((t) => t.extensions?.KHR_texture_transform || (t.texCoord ?? 0) !== (maps[0].texCoord ?? 0)))
        throw new Error(`Material "${m.name ?? ""}" moves a picture or uses several UV maps. Bake its pictures onto one UV map first.`);
    }
    for (const mesh of doc.meshes ?? []) for (const p of mesh.primitives) {
      const positions = doc.accessors[p.attributes.POSITION];
      const count = p.indices === undefined ? positions?.count : doc.accessors[p.indices]?.count;
      if ((p.mode ?? 4) !== 4 || positions?.type !== "VEC3" || !count || count % 3)
        throw new Error(`Mesh "${mesh.name ?? ""}" needs whole triangles. Export it as triangles with positions.`);
    }
    return { clip: index, at };
  };
  try {
    const shapes = new Map<string, Shape>();
    function take(parts: Part[]): void {
      for (const { name, shape, parts: children } of parts) {
        if (shape) {
          const { co, corners, layers } = shape.mesh;
          if (!corners.length || corners.some((v) => v < 0 || 3 * v >= co.length) || !co.every(Number.isFinite) || layers.some((l) => !l.data.every(Number.isFinite)))
            throw new Error(`Part "${name}" has missing triangles or invalid points. Repair its mesh before exporting.`);
          let key = name;
          for (let n = 2; shapes.has(key); n++) key = `${name} ${n}`;
          shapes.set(key, shape);
        }
        take(children);
      }
    }
    take(read(file, pose));
    if (!shapes.size) throw new Error("The scene has no shapes. Export a scene with meshes.");
    const parts = Object.fromEntries(shapes);
    if (clip === undefined) saved.set(parts, new Uint8Array(file));
    return parts;
  } catch (error) {
    const why = error instanceof TypeError || error instanceof RangeError || error instanceof SyntaxError ? "The GLB is incomplete. Export it again with the data inside." : (error as Error).message;
    throw new Error(`model: ${why}`);
  }
}
