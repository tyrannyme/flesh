import { Matrix4, Quaternion, Vector3 } from "../math.js";
import { angles, animations } from "./animation.ts";
import { Scene, field, int, properties, property } from "./binary.ts";
import { geometry, type Part } from "./geometry.ts";
import { Input } from "./input.ts";
import { materials, type Decode } from "./materials.ts";

/** Write one FBX model per glTF node, including animated nodes without a rig. */
export function writeFbx(
  bytes: Uint8Array,
  { decode, clip, vertexColors = "srgb" }: { decode?: Decode; clip?: string; vertexColors?: "srgb" | "linear" } = {},
): {
  bytes: Uint8Array;
  clips: string[];
  leftOut: string[];
  missingTextures: string[];
} {
  const input = new Input(bytes);
  const { model } = input;
  if (vertexColors !== "srgb" && vertexColors !== "linear")
    throw new Error('writeFbx: use vertexColors "linear" for Unreal or "srgb" for the default.');
  if (clip !== undefined) {
    const takes = (model.animations ?? []).map((a, i) => ({ ...a, name: a.name || `Animation ${i + 1}` }));
    model.animations = takes.filter((a) => a.name === clip);
    if (!model.animations.length)
      throw new Error(`No FBX clip named "${clip}". ${takes.length ? "Choose from " + takes.map((a) => a.name).join(", ") : "Add a clip to the model first"}.`);
  }
  const scene = new Scene();
  const parts = new Map<number, Part>();
  const leftOut: string[] = [];
  const missingTextures = new Set<string>();
  const material = materials(scene, input, leftOut, missingTextures, decode);
  const joints = new Set(model.skins?.flatMap((s) => s.joints));
  // FBX identifies a node by ID. FBXLoader binds tracks by sanitized name,
  // so disambiguate collisions only where that could move the wrong part.
  const animated = new Set(model.animations?.flatMap((a) => a.channels.map((c) => c.target.node)));
  const names = new Map<string, number>();
  function visit(index: number, parent?: Part) {
    if (parts.has(index)) throw new Error(`Node ${index} occurs twice. Give each part one parent.`);
    const node = model.nodes[index]!;
    const base = node.name || `Node ${index + 1}`;
    let name = base;
    for (let n = 2; ; n++) {
      const key = name.replace(/\s/g, "_").replace(/[\[\].:/]/g, "");
      const prior = names.get(key);
      if (prior === undefined || (!animated.has(index) && !animated.has(prior))) {
        names.set(key, index);
        break;
      }
      name = base + "_" + n;
    }
    if (node.extensions?.EXT_mesh_gpu_instancing)
      throw new Error(`${name}: Expand GPU instances into nodes first.`);
    const t = new Vector3(...(node.translation ?? [0, 0, 0])),
      r = new Quaternion(...(node.rotation ?? [0, 0, 0, 1])).normalize(),
      s = new Vector3(...(node.scale ?? [1, 1, 1]));
    const world = new Matrix4().compose(t, r, s);
    if (node.matrix) world.fromArray(node.matrix).decompose(t, r, s);
    if (!world.elements.every(Number.isFinite) || !r.toArray().every(Number.isFinite))
      throw new Error(`${name}: Export a finite, decomposable transform.`);
    if (parent) world.premultiply(parent.world);
    const kind = node.mesh !== undefined ? "Mesh" : joints.has(index) ? "LimbNode" : "Null";
    const id = scene.object(
      "Model",
      name,
      kind,
      field("Version", int(232)),
      properties(
        property("Lcl Translation", "Lcl Translation", ...t.toArray()),
        property("Lcl Rotation", "Lcl Rotation", ...angles(r)),
        property("Lcl Scaling", "Lcl Scaling", ...s.toArray()),
        property("InheritType", "enum", int(1)),
        property("DefaultAttributeIndex", "int", int(0)),
      ),
      field("Shading", true),
      field("Culling", "CullingOff"),
    );
    scene.connect(id, parent?.id ?? 0n);
    if (kind !== "Mesh")
      scene.connect(
        scene.object(
          "NodeAttribute",
          name,
          kind,
          field("TypeFlags", kind === "Null" ? "Null" : "Skeleton"),
          properties(property("Size", "double", 1)),
        ),
        id,
      );
    const part: Part = { id, name, world, ...(parent ? { parent } : {}), shapes: [] };
    parts.set(index, part);
    for (const child of node.children ?? []) visit(child, part);
  }
  const active = model.scenes?.[model.scene ?? 0];
  const children = new Set(model.nodes?.flatMap((n) => n.children ?? []));
  const roots = active
    ? (active.nodes ?? [])
    : (model.nodes?.map((_, i) => i).filter((i) => !children.has(i)) ?? []);
  for (const root of roots) visit(root);
  let meshes = 0;
  for (const [index, part] of parts) {
    if (model.nodes[index]!.mesh === undefined) continue;
    try {
      geometry(scene, input, parts, index, material, vertexColors);
    } catch (error) {
      throw new Error(`${part.name}: ${(error as Error).message}`);
    }
    meshes++;
  }
  if (!meshes) throw new Error("The scene contains no meshes. Export a model with triangles.");
  const clips = animations(scene, input, parts);
  return { bytes: scene.finish(), clips, leftOut: leftOut.sort(), missingTextures: [...missingTextures].sort() };
}
