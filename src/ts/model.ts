import { prepareGlb } from "./prepare.ts";
import { apart, opened, read, textureMaps, unbind } from "./read.ts";
import type { Part, Revision } from "./glb.ts";
import { Socket } from "./socket.ts";
import { carried, layerOf, Shape, type Point } from "./shape.ts";
import { back, NOWHERE, type Matrix } from "./rig.ts";
import { MORPH, WEIGHT } from "./kernel.ts";

// The keys remain just the shapes. Only moving, given this same object, needs the file behind them.
interface Saved {
  file: Uint8Array;
  parts: Map<string, { at: number; shape: Shape }>;
  aliases: Map<string, string>;
  materials: Map<number, number>;
}
export const saved = new WeakMap<object, Saved>();

/** Questions list paths, edits list node names. Either spelling finds the same shape without
 * adding another part when a script spreads the model. Reserve literal names before assigning paths. */
export function namedShapes(tree: Part[], listPaths = false) {
  const shapes = new Map<string, Shape>();
  const paths = new Map<string, string>();
  function take(parts: Part[], above: string): void {
    for (const { name, shape, parts: children } of parts) {
      const path = above + name;
      if (shape) {
        let key = name;
        for (let n = 2; shapes.has(key); n++) key = `${name} ${n}`;
        shapes.set(key, shape);
        paths.set(key, path);
      }
      take(children, path + ".");
    }
  }
  take(tree, "");
  const parts: Record<string, Shape> = {};
  const aliases = new Map<string, string>();
  for (const [key, shape] of shapes) {
    const base = paths.get(key)!;
    let path = base;
    for (let n = 2; path !== key && (shapes.has(path) || aliases.has(path)); n++) path = `${base} ${n}`;
    if (path !== key) aliases.set(path, key);
    Object.defineProperty(parts, key, { value: shape, enumerable: !listPaths || key === path, writable: true, configurable: true });
    if (path !== key) Object.defineProperty(parts, path, { value: shape, enumerable: listPaths });
  }
  return { parts, shapes, aliases };
}

type ModelOptions = { clip?: string; at?: number } & NonNullable<Parameters<typeof prepareGlb>[1]>;
/** The shapes of a GLB by node name. Give the result to moving to keep the rest of the file. */
export function model(file: Uint8Array, options: ModelOptions = {}): Record<string, Shape> {
  return editable(file, options, false);
}

export function editable(file: Uint8Array, { clip, at, decode }: ModelOptions, listPaths: boolean): Record<string, Shape> {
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
    for (const mesh of doc.meshes ?? []) for (const p of mesh.primitives) {
      const positions = doc.accessors[p.attributes.POSITION];
      const count = p.indices === undefined ? positions?.count : doc.accessors[p.indices]?.count;
      if ((p.mode ?? 4) !== 4 || positions?.type !== "VEC3" || !count || count % 3)
        throw new Error(`Mesh "${mesh.name ?? ""}" needs whole triangles. Export it as triangles with positions.`);
    }
    return { clip: index, at };
  };
  try {
    file = prepareGlb(file, { decode });
    const edit = { nodes: new Map<Shape, number>(), materials: new Map<number, number>() };
    const { parts, shapes, aliases } = namedShapes(read(file, pose, clip === undefined ? edit : undefined), listPaths);
    for (const [name, shape] of shapes) {
      const { co, corners, layers } = shape.mesh;
      if (!corners.length || corners.some((v) => v < 0 || 3 * v >= co.length) || !co.every(Number.isFinite) || layers.some((l) => !l.data.every(Number.isFinite)))
        throw new Error(`Part "${name}" has missing triangles or invalid points. Repair its mesh before exporting.`);
    }
    if (!shapes.size) throw new Error("The scene has no shapes. Export a scene with meshes.");
    if (clip === undefined) saved.set(parts, {
      file: new Uint8Array(file), materials: edit.materials, aliases,
      parts: new Map([...shapes].map(([name, shape]) => [name, { at: edit.nodes.get(shape)!, shape }])),
    });
    return parts;
  } catch (error) {
    const why = error instanceof TypeError || error instanceof RangeError || error instanceof SyntaxError ? "The GLB is incomplete. Export it again with the data inside." : (error as Error).message;
    throw new Error(`model: ${why}`);
  }
}

/** Changes are in the rest pose, in metres. Only changed meshes go back into the space of their node or skin. */
export interface Changes {
  parts?: Record<string, Shape | null>;
  pivots?: Record<string, Point>;
  /** Rigid parts and sockets to carry on the new bones. */
  attach?: Record<string, string>;
}

/** A path used as a replacement key edits the original node rather than adding a second mesh. */
export function byNode<T>(old: Saved, entries: Record<string, T> | undefined) {
  if (!entries || !old.aliases.size) return entries;
  const result: Record<string, T> = Object.create(null);
  for (const [name, value] of Object.entries(entries)) {
    const key = old.aliases.get(name) ?? name;
    if (Object.hasOwn(result, key)) throw new Error(`moving: "${key}" has two changes. Give it once, by name or by path.`);
    result[key] = value;
  }
  return result;
}

/** A replacement skeleton starts from the visible rest pose. Layers from a GLB refer to a node and a
 * joint or target index. The joint indices expire here, but the names of the expressions survive. */
export function rebind(old: Saved, bones: string[], { parts = {}, pivots = {}, attach = {} }: Changes, notes: string[]) {
  const file = opened(old.file);
  const { json, stands, holds } = file;
  const joints = new Set<number>((json.skins ?? []).flatMap((skin: any) => skin.joints));
  const parent = new Map<number, number>();
  for (const [at, node] of json.nodes.entries()) for (const child of node.children ?? []) parent.set(child, at);
  const names = new Map([...old.parts].map(([name, { at }]) => [at, name]));
  const carriers = new Map(Object.entries(attach));
  const result: Record<string, Shape | Socket> = Object.create(null);
  const targets = new Map<number, string[]>();
  for (const [name, { at }] of old.parts) {
    const from = holds.get(at) ?? at;
    const mesh = json.meshes[json.nodes[from].mesh];
    const keys: string[] = Array.from({ length: mesh.primitives[0].targets?.length ?? 0 }, (_, i) => mesh.extras?.targetNames?.[i] ?? `Morph ${i}`);
    targets.set(from, keys);
    names.set(from, name);
    if (parts[name] !== null) notes.push(...differences(name, mesh, json));
  }
  for (const name of new Set([...old.parts.keys(), ...Object.keys(parts)])) {
    const oldPart = old.parts.get(name);
    const shape = Object.hasOwn(parts, name) ? parts[name] : oldPart?.shape;
    if (shape === null && oldPart) continue;
    if (!(shape instanceof Shape)) throw new Error(`moving: give "${name}" a shape or remove an existing part with null.`);
    const keys = new Set<string>();
    const layers = shape.mesh.layers.flatMap((layer) => {
      const tag = carried(layer.id);
      if (tag?.kind === "bone" && tag.name.startsWith("\0")) return [];
      if (tag?.kind !== "morph") return [layer];
      let target = tag.name;
      if (target.startsWith("\0")) {
        const [node, index] = target.slice(1).split(":").map(Number);
        target = targets.get(node!)?.[index!] ?? "";
        if (!target) throw new Error(`moving: "${name}" carries an unknown expression. Use a shape from this model.`);
      }
      if (keys.has(target)) throw new Error(`moving: "${name}" already has the morph "${target}". Give the new morph another name.`);
      keys.add(target);
      return [{ ...layer, id: layerOf("morph", target) }];
    });
    let next = new Shape({ ...shape.mesh, layers }, shape.origin);
    const pivot = Object.hasOwn(pivots, name) ? pivots[name] : undefined;
    if (pivot !== undefined) {
      if (!Array.isArray(pivot) || pivot.length !== 3 || !pivot.every(Number.isFinite))
        throw new Error(`moving: give "${name}" a pivot in metres, as in [0, 1, 0].`);
      next = next.pivot(pivot[0], pivot[1], pivot[2]);
    }
    const on = carriers.get(name);
    const above = parent.get(oldPart?.at ?? -1);
    if (on !== undefined) next = next.follow(on);
    else if (above !== undefined && joints.has(above) && !Object.hasOwn(parts, name) && bones.includes(json.nodes[above].name))
      next = next.follow(json.nodes[above].name);
    result[name] = next;
  }
  for (const name of Object.keys(pivots)) if (!result[name])
    throw new Error(`moving: there is no part "${name}" for that pivot. Choose from ${Object.keys(result).join(", ")}.`);
  const inherited = new Map<string, string>();
  for (const [at, node] of json.nodes.entries()) {
    if (!stands[at] || node.mesh !== undefined || node.children?.length || joints.has(at) || node.camera !== undefined || node.extensions?.KHR_lights_punctual || !node.name) continue;
    const name = node.name;
    if (result[name] || bones.includes(name)) throw new Error(`moving: socket "${name}" shares a name with a part, socket or bone. Give each its own name.`);
    const { at: point, turn } = apart(stands[at]!);
    const above = parent.get(at);
    let on = carriers.get(name);
    if (above !== undefined && on === undefined) {
      const was = json.nodes[above].name;
      if (bones.includes(was)) on = was;
      else if (names.has(above) && result[names.get(above)!]) inherited.set(name, names.get(above)!);
      else if (joints.has(above)) notes.push(`Socket "${name}" stays at rest because bone "${was}" is gone. Give it a bone in attach.`);
    }
    result[name] = new Socket(point!, turn!, on);
  }
  for (const [name, on] of carriers) {
    if (!result[name]) throw new Error(`moving: there is no part or socket "${name}" to attach. Choose from ${Object.keys(result).join(", ")}.`);
    if (!bones.includes(on)) throw new Error(`moving: "${name}" follows "${on}", which is no bone. Choose from ${bones.join(", ")}.`);
  }
  return { parts: result, inherited, file, targets, names, parent };
}

function inverse(m: Matrix, name: string): Matrix {
  const way = back(m);
  if (!way) throw new Error(`moving: "${name}" is scaled to nothing. Give it a scale before changing its shape.`);
  return way;
}

const place = (m: Matrix, [x, y, z]: Point): Point => [0, 1, 2].map((r) =>
  m[r * 4]! * x + m[r * 4 + 1]! * y + m[r * 4 + 2]! * z + m[r * 4 + 3]!) as unknown as Point;

const layers = (s: Shape) => s.mesh.layers.flatMap((l) => {
  const c = carried(l.id);
  return c && ["bone", "morph", "chain"].includes(c.kind) ? [{ ...c, data: l.data }] : [];
});

/** Keep each interpolated row. A cut or a union can bring in points from an unweighted tool. */
function weightsOf(name: string, shape: Shape, before: Shape | undefined, width: number, notes: string[]) {
  const count = shape.mesh.co.length / 3;
  const data = new Float64Array(count * width);
  const put = (from: Shape, only?: Set<number>) => {
    for (const c of layers(from)) if (c.kind === "bone") {
      const b = Number(c.name.split(":")[1]);
      c.data.forEach((w, v) => { if (!only || only.has(v)) data[v * width + b] = w; });
    }
  };
  put(shape);
  const missing = new Set<number>();
  for (let v = 0; v < count; v++) if (!data.subarray(v * width, (v + 1) * width).some((w) => w > 0)) missing.add(v);
  if (missing.size && before) {
    put(shape.follow(before), missing);
    notes.push(`"${name}" took weights for ${missing.size} new points from the nearest skin.`);
  }
  // Undo the bind with the same four shares that pack_bones writes, including its tie order.
  let reduced = false;
  for (let v = 0; v < count; v++) {
    const row = data.subarray(v * width, (v + 1) * width);
    const used: number[] = [];
    for (let j = 0; j < width; j++) if (row[j]! > 0) used.push(j);
    if (used.length <= 4) continue;
    reduced = true;
    used.sort((a, b) => row[b]! - row[a]!);
    for (const j of used.slice(4)) row[j] = 0;
  }
  if (reduced) notes.push(`"${name}" uses the four strongest weights at each point. Leave its mesh unchanged to keep more.`);
  return { id: WEIGHT, on: 0 as const, width, mixes: true, data };
}

/** Only a changed primitive goes through the mesh writer. Say what it cannot bring along. */
function differences(name: string, mesh: any, json: any): string[] {
  const lost = new Set<string>();
  for (const p of mesh.primitives) {
    const maps = textureMaps(json.materials?.[p.material]).unique.length;
    for (const key of Object.keys(p.attributes)) {
      if (/^TEXCOORD_\d+$/.test(key) && Number(key.slice(9)) < Math.max(1, maps)) continue;
      if (!/^(POSITION|NORMAL|COLOR_0|JOINTS_\d+|WEIGHTS_\d+)$/.test(key)) lost.add(key);
    }
    for (const key of Object.keys(p.extensions ?? {})) lost.add(key);
    if (p.extras) lost.add("primitive extras");
    for (const target of p.targets ?? []) for (const key of Object.keys(target)) if (key !== "POSITION") lost.add(`morph ${key}`);
  }
  for (const key of Object.keys(mesh.extensions ?? {})) lost.add(key);
  return lost.size ? [`"${name}" has ${[...lost].join(", ")}. Its new mesh leaves these out and computes its own normals. Leave the mesh unchanged to keep them.`] : [];
}

export function revise(old: Saved, { parts = {}, pivots = {} }: Changes, clips: Record<string, unknown>) {
  const file = opened(old.file);
  const { json, data, roots, stands, holds, pose, morphed, numbers } = file;
  if (json.scenes.length !== 1 || json.buffers.length !== 1 || json.buffers[0].uri)
    throw new Error("moving: editing needs one scene and one embedded buffer. Export just that scene in a GLB.");
  const animations = json.animations ?? [];
  const replaced = new Set();
  for (const [name, moves] of Object.entries(clips)) {
    const found = animations.filter((a: any, i: number) => (a.name ?? `Clip ${i}`) === name);
    if (found.length > 1) throw new Error(`moving: several clips are called "${name}". Give them different names first.`);
    if (!found.length && moves === null) throw new Error(`moving: there is no clip "${name}" to remove. Check its name.`);
    if (found.length) replaced.add(found[0]);
  }
  if (replaced.size) json.animations = animations.filter((a: unknown) => !replaced.has(a));
  if (!json.animations?.length) delete json.animations;
  const revision: Revision = { json, data, nodes: new Map(), materials: old.materials, shifted: [] };
  const parents = new Map<number, number>();
  const names = new Map<string, number>();
  const named = (at: number): string => json.nodes[at].name ?? `Part ${at}`;
  for (const [name, { at }] of old.parts) names.set(name, at);
  for (const [at, n] of json.nodes.entries()) {
    if (!stands[at]) continue;
    for (const c of n.children ?? []) parents.set(c, at);
    if (n.mesh !== undefined || holds.has(at)) continue;
    const name = named(at);
    let key = name;
    for (let k = 2; names.has(key); k++) key = `${name} ${k}`;
    names.set(key, at);
  }
  const parent = (at: number) => stands[parents.get(at)!] ?? NOWHERE;
  const targets = (at: number): string[] => {
    const mesh = json.meshes[json.nodes[at].mesh];
    return Array.from({ length: mesh?.primitives[0].targets?.length ?? 0 }, (_, i) => mesh.extras?.targetNames?.[i] ?? `Morph ${i}`);
  };
  const wider = new Map<number, { old: number; width: number }>();
  const followers = new Map<string, string>();
  const meshes: Part[] = [];
  const notes: string[] = [];
  const removed = new Set<number>();
  const joints = new Set<number>((json.skins ?? []).flatMap((s: any) => [...s.joints, s.skeleton]));
  const tracks = (at: number, path?: string) => (json.animations ?? []).filter((a: any) =>
    a.channels.some((c: any) => c.target.node === at && (!path || path === c.target.path)));
  for (const [name, shape] of Object.entries(parts)) if (shape === null) {
    const found = old.parts.get(name);
    if (!found) throw new Error(`moving: there is no part "${name}" to remove. Choose from ${[...old.parts.keys()].join(", ")}.`);
    const { at } = found;
    const held = holds.get(at);
    const below: number[] = (json.nodes[at].children ?? []).filter((c: number) => c !== held);
    const clips = [...tracks(at), ...(held === undefined ? [] : tracks(held))].map((a) => a.name);
    if (below.length || clips.length || joints.has(at)) throw new Error(`moving: keep "${name}". ${[
      ...(below.length ? [`${below.map(named).join(", ")} hangs on it`] : []),
      ...(clips.length ? [`the clips ${clips.join(", ")} move it`] : []),
      ...(joints.has(at) ? ["it belongs to a skeleton"] : []),
    ].join(" and ")}. Replace the shape instead.`);
    removed.add(at);
    if (held !== undefined) removed.add(held);
    names.delete(name);
  }
  for (const [name, point] of Object.entries(pivots)) {
    const at = old.parts.get(name)?.at;
    if (at === undefined || removed.has(at) || json.nodes[at].skin !== undefined || !Array.isArray(point) || point.length !== 3 || !point.every(Number.isFinite))
      throw new Error(`moving: give a rigid part a pivot in metres, as in pivots: { lid: [0, 1, 0] }. Check "${name}".`);
    const n = json.nodes[at];
    const child = n.children?.find((c: number) => c !== holds.get(at) && !removed.has(c));
    if (child !== undefined || joints.has(at))
      throw new Error(`moving: "${name}" ${child !== undefined ? `carries "${named(child)}"` : "is a joint"}. Keep its pivot to keep the rest in place.`);
    const to = place(inverse(parent(at), name), point);
    const offset = to.map((x, i) => x - (n.translation?.[i] ?? 0));
    if (n.matrix) n.matrix.splice(12, 3, ...to);
    else n.translation = to;
    // A translation key replaces the rest translation. Move it too, keeping cubic tangents and shared tracks intact.
    for (const clip of tracks(at, "translation")) {
      const channel = clip.channels.find((c: any) => c.target.node === at && c.target.path === "translation");
      if (clip.channels.some((c: any) => c !== channel && c.sampler === channel.sampler))
        channel.sampler = clip.samplers.push({ ...clip.samplers[channel.sampler] }) - 1;
      const sampler = clip.samplers[channel.sampler];
      const values = numbers(sampler.output);
      const curved = sampler.interpolation === "CUBICSPLINE";
      for (let i = curved ? 3 : 0; i < values.length; i += curved ? 9 : 3)
        for (let a = 0; a < 3; a++) values[i + a]! += offset[a]!;
      revision.shifted.push({ sampler, values });
    }
    const move = (m: Matrix) => m.map((x, k) => k % 4 === 3 ? x + point[k >> 2]! - stands[at]![k]! : x);
    const held = holds.get(at);
    if (held !== undefined) stands[held] = move(stands[held]!);
    stands[at] = move(stands[at]!);
  }
  const all = new Map(Object.entries(parts));
  for (const key of Object.keys(pivots)) if (!all.has(key)) all.set(key, old.parts.get(key)!.shape);
  for (const [name, value] of all) {
    if (value === null) continue;
    if (!(value instanceof Shape) || !value.mesh.corners.length) throw new Error(`moving: "${name}" needs a shape with faces. Give it one or use null to remove it.`);
    const before = old.parts.get(name);
    if (before?.shape === value && !Object.hasOwn(pivots, name)) continue;
    let shape = value;
    let carriedBy = layers(shape);
    const on = carriedBy.find((c) => !c.name.startsWith("\0") && c.kind !== "morph");
    if (on && (before || on.kind !== "bone" || !on.data.every((w) => w === 1) || carriedBy.filter((c) => c.kind === "bone").length !== 1))
      throw new Error(`moving: "${name}" needs one carrier. Keep the original weights or put .follow("bone") on a new part.`);
    if (before && json.nodes[before.at].skin !== undefined && !carriedBy.some((l) => l.kind === "bone")) {
      shape = shape.follow(before.shape);
      carriedBy = layers(shape);
    }
    const sources = new Set(carriedBy.filter((c) => c.name.startsWith("\0")).map((c) => Number(c.name.slice(1).split(":")[0])));
    if (sources.size > 1) throw new Error(`moving: "${name}" follows several meshes. Use .follow with just one skin.`);
    const source = [...sources][0] ?? (before && (holds.get(before.at) ?? before.at));
    const skin: number | undefined = source === undefined ? undefined : json.nodes[source].skin;
    const keys = source === undefined ? [] : targets(source);
    let at = before?.at;
    if (at === undefined) {
      if (names.has(name)) throw new Error(`moving: "${name}" already names a node. Give the new shape a different name.`);
      const by = on ? names.get(on.name) : undefined;
      if (on && (by === undefined || json.nodes[by].skin !== undefined))
        throw new Error(`moving: "${name}" follows "${on.name}". Name a bone or rigid part, or pass the skin itself to .follow().`);
      at = json.nodes.push({ name, ...(skin !== undefined && { skin }) }) - 1;
      names.set(name, at);
      if (by === undefined) roots.push(at);
      else {
        (json.nodes[by].children ??= []).push(at);
        parents.set(at, by);
      }
      const m = parent(at);
      if (skin === undefined) json.nodes[at].translation = place(inverse(m, name), shape.origin);
      stands[at] = skin === undefined ? m.map((x, k) => k % 4 === 3 ? shape.origin[k >> 2]! : x) : NOWHERE;
    }
    const node = holds.get(at) ?? at;
    const n = json.nodes[node];
    if (before) notes.push(...differences(name, json.meshes[n.mesh], json));
    if (skin !== n.skin || (before && source !== node))
      throw new Error(`moving: "${name}" follows another mesh. Use the skin of "${name}" itself.`);
    const bare = shape.mesh.layers.filter((l) => !["bone", "chain", "morph"].includes(carried(l.id)?.kind ?? ""));
    if (skin !== undefined) bare.push(weightsOf(name, shape, before?.shape, json.skins[skin].joints.length, notes));
    const added = carriedBy.filter((c) => c.kind === "morph" && !c.name.startsWith("\0"));
    const previous = keys.length;
    for (const c of added) {
      if (keys.includes(c.name)) throw new Error(`moving: "${name}" already has the morph "${c.name}". Give the new morph another name.`);
      keys.push(c.name);
    }
    let co = shape.mesh.co;
    if (keys.length) {
      const width = keys.length * 3;
      const data = new Float64Array(co.length * keys.length);
      const weights = previous ? morphed(source!) : [];
      weights.push(...added.map(() => 0));
      co = co.slice();
      for (let k = 0; k < keys.length; k++) {
        const c = added[k - previous] ?? carriedBy.find((c) => c.kind === "morph" && c.name === `\0${source}:${k}`);
        if (!c) {
          notes.push(`The morph "${keys[k]}" moves no points of "${name}" after this change.`);
          continue;
        }
        c.data.forEach((x, i) => {
          data[Math.floor(i / 3) * width + 3 * k + i % 3] = x;
          co[i]! -= weights[k]! * x;
        });
      }
      bare.push({ id: MORPH, on: 0, width, mixes: true, data });
      if (added.length) {
        if (n.weights) n.weights = weights;
        if (previous) wider.set(node, { old: previous, width: keys.length });
      }
      if (!before && previous) {
        n.weights = weights;
        const from = [...old.parts].find(([, p]) => (holds.get(p.at) ?? p.at) === source);
        if (from) followers.set(name, from[0]);
        for (const a of tracks(source!, "weights")) {
          const c = a.channels.find((c: any) => c.target.node === source && c.target.path === "weights");
          a.channels.push({ ...c, target: { ...c.target, node } });
        }
      }
    }
    const world = new Shape({ ...shape.mesh, co, layers: bare });
    const local = skin === undefined ? world.matrix(inverse(stands[node]!, name)) : unbind(name, world, pose(json.skins[skin]));
    const part: Part = { name, shape: local, parts: [], morphs: keys, ...(skin === undefined ? { place: {} } : { skeleton: String(skin) }) };
    meshes.push(part);
    revision.nodes.set(name, { at: node, part });
  }
  // A sampler can also move an unchanged node or a new follower. Split it only after all followers exist.
  // In a cubic clip each tangent is another row of the same width.
  for (const a of json.animations ?? []) for (const c of a.channels) {
    const change = wider.get(c.target.node);
    if (!change || c.target.path !== "weights") continue;
    if (a.channels.some((other: any) => other !== c && other.sampler === c.sampler))
      c.sampler = a.samplers.push({ ...a.samplers[c.sampler] }) - 1;
    const sampler = a.samplers[c.sampler];
    const from = numbers(sampler.output);
    const values = new Float64Array(from.length / change.old * change.width);
    for (let i = 0; i < from.length; i += change.old)
      values.set(from.subarray(i, i + change.old), i / change.old * change.width);
    revision.shifted.push({ sampler, values, scalar: true });
  }
  if (![...old.parts.values()].some(({ at }) => !removed.has(at)) && !meshes.length)
    throw new Error("moving: the model has no shapes left. Keep or add a part.");
  for (const [name, at] of names) {
    const mesh = holds.get(at) ?? at;
    const part = revision.nodes.get(name)?.part ?? { name, parts: [], morphs: targets(mesh) };
    revision.nodes.set(name, { at, mesh, part });
  }
  if (removed.size) {
    const extra = json.extensionsUsed?.find((key: string) => !key.startsWith("KHR_materials_") && !["KHR_mesh_quantization", "KHR_lights_punctual", "KHR_texture_transform"].includes(key));
    if (extra) throw new Error(`moving: ${extra} may refer to a node by number. Replace the part or export without ${extra} before removing it.`);
    const remap = (i: number) => i - [...removed].filter((n) => n < i).length;
    const kept = (ids: number[]) => ids.filter((i) => !removed.has(i)).map(remap);
    json.nodes = json.nodes.filter((_: unknown, i: number) => !removed.has(i));
    for (const n of json.nodes) if (n.children) {
      n.children = kept(n.children);
      if (!n.children.length) delete n.children;
    }
    json.scenes[0].nodes = kept(roots);
    for (const s of json.skins ?? []) {
      s.joints = kept(s.joints);
      if (s.skeleton !== undefined) s.skeleton = remap(s.skeleton);
    }
    for (const a of json.animations ?? []) for (const { target } of a.channels) if (target.node !== undefined) target.node = remap(target.node);
    for (const target of revision.nodes.values()) {
      target.at = remap(target.at);
      target.mesh = remap(target.mesh!);
    }
  }
  const skeletons = (json.skins ?? []).map((s: any, k: number) => ({ name: String(k), bones: s.joints.map(String) }));
  return { revision, meshes, skeletons, notes, followers };
}
