import { Matrix4, Vector3 } from "../math.js";
import { maths } from "../../kernel.ts";
import { Scene, field, int, section, type Element } from "./binary.ts";
import { Input, type Primitive } from "./input.ts";
import { materials, srgb } from "./materials.ts";

export type Part = { id: bigint; name: string; world: Matrix4; parent?: Part; shapes: bigint[] };
type Cluster = { indices: number[]; weights: number[] };
type Shape = { indices: number[]; positions: number[]; normals: number[] };

function triangles(input: Input, primitive: Primitive, count: number) {
  const { indices, mode = 4 } = primitive;
  const points =
    indices === undefined
      ? Int32Array.from({ length: count }, (_, i) => i)
      : input.read(indices, 1);
  if (points.length < 3 || !points.every((i) => Number.isInteger(i) && i >= 0 && i < count))
    throw new Error("Invalid triangle indices. Rebuild the mesh.");
  if (mode === 4 && points.length % 3 === 0) return points;
  if (mode !== 5 && mode !== 6)
    throw new Error("FBX meshes need triangles. Triangulate this primitive.");
  const out = new Int32Array((points.length - 2) * 3);
  for (let i = 0; i < points.length - 2; i++) {
    const odd = mode === 5 ? i % 2 : 0;
    out[3 * i] = points[mode === 6 ? 0 : i + odd]!;
    out[3 * i + 1] = points[i + 1 - odd]!;
    out[3 * i + 2] = points[i + 2]!;
  }
  return out;
}

function weights(
  input: Input,
  primitive: Primitive,
  mapped: Int32Array,
  clusters: Cluster[],
) {
  const count = mapped.length;
  const sets = [];
  for (let set = 0; ; set++) {
    const joints = primitive.attributes["JOINTS_" + set],
      weights = primitive.attributes["WEIGHTS_" + set];
    if (joints === undefined && weights === undefined) break;
    sets.push({ ids: input.read(joints!, 4, count), values: input.read(weights!, 4, count) });
  }
  for (let i = 0; i < count; i++) {
    const point = mapped[i]!;
    if (point < 0) continue;
    let bound = false;
    for (const { ids, values } of sets) for (let j = 4 * i; j < 4 * i + 4; j++) {
      const weight = values[j]!;
      if (!weight) continue;
      const cluster = clusters[ids[j]!];
      if (!cluster || weight < 0) throw new Error("Invalid joint or weight. Bind the mesh again.");
      // Some avatars repeat a joint. Unreal keeps one entry per point in a
      // cluster, so add the influences while they are still together.
      const last = cluster.indices.length - 1;
      if (cluster.indices[last] === point) cluster.weights[last]! += weight;
      else {
        cluster.indices.push(point);
        cluster.weights.push(weight);
      }
      bound = true;
    }
    if (!bound) throw new Error("A vertex has no weight. Bind every vertex to a joint.");
  }
}

// ufbx calls Transform the geometry-to-bone matrix. TransformLink is the
// world matrix at bind time. glTF skinning ignores the mesh node transform,
// so cancel it in the bind, without changing the mesh's pivot or parent.
function bind(
  scene: Scene,
  input: Input,
  part: Part,
  parts: Map<number, Part>,
  geometry: bigint,
  skinIndex: number,
  clusters: Cluster[],
  grid: Matrix4 | undefined,
) {
  const skin = input.model.skins![skinIndex]!;
  const matrices =
    skin.inverseBindMatrices === undefined
      ? undefined
      : input.read(skin.inverseBindMatrices, 16, clusters.length);
  const toGrid = grid?.clone().invert();
  const id = scene.object(
    "Deformer",
    skin.name ?? part.name,
    "Skin",
    field("Version", int(101)),
    field("Link_DeformAcuracy", 50),
  );
  scene.connect(id, geometry);
  const pose = new Map<Part, Matrix4>();
  function include(node: Part, matrix: Matrix4) {
    for (let parent = node.parent; parent; parent = parent.parent)
      if (!pose.has(parent)) pose.set(parent, parent.world);
    pose.set(node, matrix);
  }
  include(part, part.world);
  clusters.forEach(({ indices, weights }, i) => {
    const bone = parts.get(skin.joints[i]!);
    if (!bone)
      throw new Error("A joint is outside the exported scene. Include the whole skeleton.");
    const inverse = matrices ? new Matrix4().fromArray(matrices, i * 16) : new Matrix4();
    if (toGrid) inverse.multiply(toGrid);
    if (!inverse.determinant())
      throw new Error(`${bone.name} has a singular inverse bind matrix. Bind it again.`);
    const link = part.world.clone().multiply(inverse.clone().invert());
    include(bone, link);
    const cluster = scene.object(
      "Deformer",
      bone.name,
      "Cluster",
      field("Version", int(100)),
      field("UserData", "", ""),
      field("Indexes", Int32Array.from(indices)),
      field("Weights", Float64Array.from(weights)),
      field("Transform", Float64Array.from(inverse.elements)),
      field("TransformLink", Float64Array.from(link.elements)),
    );
    scene.connect(cluster, id);
    scene.connect(bone.id, cluster);
  });
  scene.object(
    "Pose",
    part.name,
    "BindPose",
    field("Type", "BindPose"),
    field("Version", int(100)),
    field("NbPoseNodes", int(pose.size)),
    ...Array.from(pose, ([node, matrix]) =>
      section("PoseNode", [
        field("Node", node.id),
        field("Matrix", Float64Array.from(matrix.elements)),
      ]),
    ),
  );
}

// Flesh packs skinned points on a uniform grid, storing the same step and
// offset in every inverse bind. Blender also uses these binds to place bones.
// Move the grid into the points and morph deltas so bones stay in metres.
function packedGrid(input: Input, parts: Map<number, Part>, skin: number, position: number) {
  if (input.model.accessors?.[position]?.componentType !== 5122) return;
  const { joints, inverseBindMatrices } = input.model.skins![skin]!;
  const bone = parts.get(joints[0]!);
  if (!bone || inverseBindMatrices === undefined) return;
  const binds = input.read(inverseBindMatrices, 16, joints.length);
  const m = new Matrix4().fromArray(binds).premultiply(bone.world).elements;
  const step = m[0];
  if (step <= 0 || ![0, 1, 2, 4, 5, 6, 8, 9, 10].every((i) =>
    Math.abs(m[i]! - (i % 5 === 0 ? step : 0)) < step * 1e-5)) return;
  return new Matrix4().makeScale(step, step, step).setPosition(m[12], m[13], m[14]);
}

export function geometry(
  scene: Scene,
  input: Input,
  parts: Map<number, Part>,
  index: number,
  material: ReturnType<typeof materials>,
  vertexColors: "linear" | "srgb",
) {
  const node = input.model.nodes[index]!,
    part = parts.get(index)!;
  const mesh = input.model.meshes[node.mesh!]!;
  const vertices: number[] = [],
    corners: number[] = [],
    faces: number[] = [],
    smoothing: number[] = [],
    normals: number[] = [],
    slots: bigint[] = [];
  const primitives = mesh.primitives;
  const grid = node.skin === undefined || !primitives.length ? undefined
    : packedGrid(input, parts, node.skin, primitives[0]!.attributes.POSITION!);
  const step = grid?.elements[0] ?? 1;
  const layers = new Map<number, Element[]>();
  const attributes = primitives.flatMap((p) => Object.keys(p.attributes));
  const sets = (prefix: string) => {
    const names = new Set(attributes.filter((k) => k.startsWith(prefix)));
    return Array.from({ length: names.size }, (_, i): number[] => {
      if (!names.has(prefix + i)) throw new Error("Number attribute sets consecutively from zero.");
      return [];
    });
  };
  const colours = sets("COLOR_"),
    uvs = sets("TEXCOORD_");
  const shown: number[] = [];
  const clusters =
    node.skin === undefined
      ? undefined
      : input.model.skins![node.skin]!.joints.map((): Cluster => ({ indices: [], weights: [] }));
  const shapes = (primitives[0]?.targets ?? []).map((): Shape => ({
    indices: [],
    positions: [],
    normals: [],
  }));
  for (const primitive of primitives) {
    const { attributes: a } = primitive;
    const { id, uv, textured } = material(primitive.material);
    if (textured && a["TEXCOORD_" + uv.set] === undefined)
      throw new Error("A texture uses a missing UV set. Supply its coordinates.");
    if (!slots.includes(id)) {
      slots.push(id);
      scene.connect(id, part.id);
    }
    const slot = slots.indexOf(id);
    const position = input.read(a.POSITION!, 3);
    const count = position.length / 3;
    const trianglesOfPart = triangles(input, primitive, count);
    const normal = a.NORMAL === undefined ? undefined : input.read(a.NORMAL, 3, count);
    const flat = new Vector3(),
      edge = new Vector3(),
      origin = new Vector3();
    if (grid) for (let i = 0; i < position.length; i++)
      position[i] = position[i]! * step + grid.elements[12 + i % 3]!;
    // Several materials can share one accessor. Keep only this primitive's
    // points, in source order, with the same numbering for skin and shapes.
    const mapped = new Int32Array(count).fill(-1);
    for (const v of trianglesOfPart) mapped[v] = 0;
    for (let i = 0; i < count; i++) {
      if (mapped[i]! < 0) continue;
      mapped[i] = vertices.length / 3;
      vertices.push(position[3 * i]!, position[3 * i + 1]!, position[3 * i + 2]!);
    }
    for (let i = 0; i < trianglesOfPart.length; i++) {
      const vertex = trianglesOfPart[i]!,
        k = vertex * 3;
      if (i % 3 === 0) {
        faces.push(slot);
        origin.fromArray(position, k);
        flat.fromArray(position, trianglesOfPart[i + 1]! * 3).sub(origin);
        edge.fromArray(position, trianglesOfPart[i + 2]! * 3).sub(origin);
        // A split normal already has a separate vertex. Keep collapsed faces
        // out of the smooth group too, or Blender changes their neighbours'
        // normals. Compare area to edge length squared so units do not matter.
        const size = Math.max(flat.lengthSq(), edge.lengthSq());
        flat.cross(edge);
        smoothing.push(normal && flat.lengthSq() > Number.EPSILON * size * size ? 1 : 0);
        if (!normal) flat.normalize();
      }
      corners.push(mapped[vertex]!);
      if (normal) normals.push(normal[k]!, normal[k + 1]!, normal[k + 2]!);
      else normals.push(flat.x, flat.y, flat.z);
    }
    uvs.forEach((values, set) => {
      const accessor = a["TEXCOORD_" + set];
      const data = accessor === undefined ? undefined : input.read(accessor, 2, count);
      const cos = maths("cos")(uv.angle),
        sin = maths("sin")(uv.angle);
      for (let i = 0; i < count; i++) {
        if (mapped[i]! < 0) continue;
        const u = data?.[i * 2] ?? 0,
          v = data?.[i * 2 + 1] ?? 0;
        values.push(u, 1 - v);
        if (set === uv.set)
          shown.push(
            uv.u + cos * uv.x * u - sin * uv.y * v,
            1 - (uv.v + sin * uv.x * u + cos * uv.y * v),
          );
      }
    });
    colours.forEach((values, set) => {
      const accessor = a["COLOR_" + set];
      const width = input.model.accessors?.[accessor!]?.type === "VEC3" ? 3 : 4;
      const data = accessor === undefined ? undefined : input.read(accessor, width, count);
      for (let i = 0; i < count; i++) {
        if (mapped[i]! < 0) continue;
        for (let c = 0; c < 3; c++) {
          const value = data?.[i * width + c] ?? 1;
          values.push(vertexColors === "linear" ? value : srgb(value));
        }
        values.push(width === 4 ? (data?.[i * width + 3] ?? 1) : 1);
      }
    });
    if (clusters) weights(input, primitive, mapped, clusters);
    if ((primitive.targets?.length ?? 0) !== shapes.length)
      throw new Error("Use the same morph targets on every primitive.");
    shapes.forEach((shape, j) => {
      const target = primitive.targets![j]!;
      const delta =
        target.POSITION === undefined ? undefined : input.read(target.POSITION, 3, count);
      const direction =
        target.NORMAL === undefined ? undefined : input.read(target.NORMAL, 3, count);
      for (let i = 0; i < count; i++) {
        if (mapped[i]! < 0) continue;
        shape.indices.push(mapped[i]!);
        for (let c = 0; c < 3; c++) {
          shape.positions.push((delta?.[3 * i + c] ?? 0) * step);
          shape.normals.push(direction?.[3 * i + c] ?? 0);
        }
      }
    });
  }
  if (!faces.length) throw new Error("The mesh has no triangles.");
  const fields = [
    field("GeometryVersion", int(124)),
    field("Vertices", Float64Array.from(vertices)),
    field(
      "PolygonVertexIndex",
      Int32Array.from(corners, (v, i) => (i % 3 === 2 ? ~v : v)),
    ),
  ];
  function layer(
    kind: string,
    set: number,
    name: string,
    mapping: string,
    reference: string,
    ...content: Element[]
  ) {
    const type = "LayerElement" + kind;
    fields.push(
      section(
        type,
        [
          field("Version", int(101)),
          field("Name", name),
          field("MappingInformationType", mapping),
          field("ReferenceInformationType", reference),
          ...content,
        ],
        int(set),
      ),
    );
    if (!layers.has(set)) layers.set(set, []);
    layers
      .get(set)!
      .push(section("LayerElement", [field("Type", type), field("TypedIndex", int(set))]));
  }
  layer("Normal", 0, "", "ByPolygonVertex", "Direct", field("Normals", Float64Array.from(normals)));
  layer(
    "Material",
    0,
    "",
    "ByPolygon",
    "IndexToDirect",
    field("Materials", Int32Array.from(faces)),
  );
  layer("Smoothing", 0, "", "ByPolygon", "Direct", field("Smoothing", Int32Array.from(smoothing)));
  const indices = Int32Array.from(corners);
  if (uvs.length && shown.length !== (vertices.length / 3) * 2)
    throw new Error("A texture uses a missing UV set. Supply its coordinates.");
  // Retain secondary sets, including a light map which happens to
  // coincide with the texture map on this mesh.
  const primary = uvs.findIndex((values) => values.every((v, i) => v === shown[i]));
  const maps = uvs.length ? [shown, ...uvs.filter((_, i) => i !== primary)] : [];
  maps.forEach((values, set) =>
    layer(
      "UV",
      set,
      set ? "UV" + set : "Textures",
      "ByPolygonVertex",
      "IndexToDirect",
      field("UV", Float64Array.from(values)),
      field("UVIndex", indices),
    ),
  );
  colours.forEach((values, set) =>
    layer(
      "Color",
      set,
      "Color" + set,
      "ByPolygonVertex",
      "IndexToDirect",
      field("Colors", Float64Array.from(values)),
      field("ColorIndex", indices),
    ),
  );
  for (const [set, items] of layers)
    fields.push(section("Layer", [field("Version", int(100)), ...items], int(set)));
  const geometry = scene.object("Geometry", mesh.name || part.name, "Mesh", ...fields);
  scene.connect(geometry, part.id);
  if (clusters) bind(scene, input, part, parts, geometry, node.skin!, clusters, grid);
  if (shapes.length) {
    const blend = scene.object("Deformer", part.name, "BlendShape", field("Version", int(100)));
    scene.connect(blend, geometry);
    shapes.forEach(({ indices, positions, normals }, i) => {
      const name = mesh.extras?.targetNames?.[i] ?? `Expression ${i + 1}`;
      const amount = (node.weights ?? mesh.weights)?.[i] ?? 0;
      const channel = scene.object(
        "Deformer",
        name,
        "BlendShapeChannel",
        field("Version", int(100)),
        field("DeformPercent", 100 * amount),
        field("FullWeights", new Float64Array([100])),
      );
      part.shapes.push(channel);
      scene.connect(channel, blend);
      const shape = scene.object(
        "Geometry",
        name,
        "Shape",
        field("Version", int(100)),
        field("Indexes", Int32Array.from(indices)),
        field("Vertices", Float64Array.from(positions)),
        field("Normals", Float64Array.from(normals)),
      );
      scene.connect(shape, channel);
    });
  }
}
