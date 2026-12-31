import { Matrix3, Matrix4, Vector3 } from "../math.js";
import { FbxObject, type Fbx, type RecordNode } from "./fbx-tree.ts";
import { check, Glb } from "./glb.ts";

function matrix(node: RecordNode, key: string) {
  const a = node.numbers(key);
  if (!a.length) return;
  check(a.length === 16, "Invalid " + key + " matrix.");
  return new Matrix4().fromArray(a);
}

export function poses(scene: Fbx) {
  const bind = new Map<string, Matrix4>();
  for (const pose of scene.all("Pose"))
    if (pose.kind === "BindPose") {
      for (const p of pose.all("PoseNode")) {
        const m = matrix(p, "Matrix");
        if (m) bind.set(p.text("Node"), m);
      }
    }
  return bind;
}

// ufbx's geometry_to_bone is the cluster Transform. Without it, change
// coordinates from the mesh's bind space to the joint's bind space.
function skinning(
  glb: Glb,
  m: FbxObject,
  skin: FbxObject,
  count: number,
  nodes: Map<FbxObject, number>,
  bind: Map<string, Matrix4>,
) {
  const joints: number[] = [],
    inverse: number[] = [];
  const influences = new Map<number, { joint: number; weight: number }[]>();
  const used = new Set<number>();
  let total = 0;
  for (const cluster of skin.connected("Deformer")) {
    if (cluster.kind !== "Cluster") continue;
    const bone = cluster.connected("Model")[0];
    check(bone, "A skin cluster has no joint.");
    const node = nodes.get(bone);
    check(
      node !== undefined && !used.has(node) && joints.length < 65535,
      "Invalid or duplicate skin joint.",
    );
    used.add(node);
    const joint = joints.push(node) - 1;
    const indices = cluster.numbers("Indexes"),
      weights = cluster.numbers("Weights");
    total += indices.length;
    check(indices.length === weights.length && total <= 4000000, "Invalid skin weight count.");
    for (let i = 0; i < indices.length; i++) {
      const v = indices[i]!,
        weight = weights[i]!;
      check(Number.isInteger(v) && v >= 0 && v < count && weight >= 0, "Invalid skin weight.");
      if (!weight) continue;
      const list = influences.get(v) ?? [];
      list.push({ joint, weight });
      list.sort((a, b) => b.weight - a.weight);
      if (list.length > 4) {
        glb.leftOut.add("Only the four strongest joint weights per vertex are kept.");
        list.pop();
      }
      influences.set(v, list);
    }
    let ibm = matrix(cluster, "Transform");
    if (!ibm) {
      const link = matrix(cluster, "TransformLink") ?? bind.get(bone.id),
        mesh = bind.get(m.id);
      check(link && mesh && link.determinant(), "Missing skin bind pose.");
      ibm = link.clone().invert().multiply(mesh);
    }
    // FBX exporters leave small rounding errors in the affine row.
    ibm.elements[3] = ibm.elements[7] = ibm.elements[11] = 0;
    ibm.elements[15] = 1;
    inverse.push(...ibm.elements);
  }
  check(joints.length, "Skin has no joints.");
  // A point with no cluster follows the mesh itself.
  let rigid = -1;
  if (influences.size < count) {
    rigid = joints.push(nodes.get(m)!) - 1;
    inverse.push(...new Matrix4().elements);
  }
  const index =
    glb.skins.push({
      name: skin.name || m.name,
      joints,
      inverseBindMatrices: glb.data(inverse, "MAT4", "other"),
    }) - 1;
  glb.nodes[nodes.get(m)!]!.skin = index;
  return (control: number[], attributes: Record<string, number>) => {
    const bones = new Uint16Array(control.length * 4),
      weights = new Float32Array(control.length * 4);
    control.forEach((v, i) => {
      const list = influences.get(v);
      if (!list) {
        bones[i * 4] = rigid;
        weights[i * 4] = 1;
        return;
      }
      const sum = list.reduce((s, w) => s + w.weight, 0);
      list.forEach(({ joint, weight }, j) => {
        bones[i * 4 + j] = joint;
        weights[i * 4 + j] = weight / sum;
      });
    });
    attributes.JOINTS_0 = glb.data(bones, "VEC4", "joint");
    attributes.WEIGHTS_0 = glb.data(weights, "VEC4");
  };
}

export type Shape = { name: string; channel: FbxObject; peak: number; levels: number[] };
// An in-between channel is a piecewise linear curve through the base at
// zero. FBX extrapolates along its end segments, including negative shapes.
export function weightAt({ levels, peak }: Shape, value: number) {
  let i = 1;
  while (i < levels.length - 1 && value > levels[i]!) i++;
  const a = levels[i - 1]!,
    b = levels[i]!,
    t = (value - a) / (b - a);
  return peak === a ? 1 - t : peak === b ? t : 0;
}

export function deform(
  glb: Glb,
  m: FbxObject,
  g: FbxObject,
  geometry: Matrix4,
  nodes: Map<FbxObject, number>,
  bind: Map<string, Matrix4>,
) {
  const count = g.numbers("Vertices").length / 3;
  check(Number.isInteger(count) && count > 0 && count <= 2000000, "Invalid control point count.");
  const deformers = g.connected("Deformer"),
    skins = deformers.filter((d) => d.kind === "Skin"),
    skin = skins[0];
  if (skins.length > 1) glb.leftOut.add(m.name + " uses only its first skin.");
  const bones = skin && skinning(glb, m, skin, count, nodes, bind);
  const shapes: Shape[] = [];
  const targets: { positions: number[]; normals: number[]; lookup: Map<number, number> }[] = [];
  const vector = new Matrix3().setFromMatrix4(geometry),
    normal = new Matrix3().getNormalMatrix(geometry);
  let work = 0;
  function channel(c: FbxObject, parts: FbxObject[]) {
    const full = c.numbers("FullWeights");
    check(
      shapes.length + parts.length <= 256 && (!full.length || full.length === parts.length),
      "Invalid blend shape count.",
    );
    const levels = [0, ...(full.length ? full : [100])].sort((a, b) => a - b);
    check(
      levels.length === parts.length + 1 && new Set(levels).size === levels.length,
      "Invalid blend shape weights.",
    );
    for (const [i, part] of parts.entries()) {
      const name = part.name || c.name;
      g.spend(8 * name.length);
      shapes.push({ name, channel: c, peak: full[i] ?? 100, levels });
      const indices = part.numbers("Indexes"),
        positions = part.numbers("Vertices"),
        normals = part.numbers("Normals");
      work += positions.length;
      check(
        work <= 12000000 &&
          positions.length === 3 * (indices.length || count) &&
          (!normals.length || normals.length === positions.length),
        "Invalid blend shape " + name + ".",
      );
      const lookup = new Map<number, number>();
      indices.forEach((v, i) => {
        check(Number.isInteger(v) && v >= 0 && v < count, "Invalid blend shape vertex.");
        lookup.set(v, i);
      });
      targets.push({ positions, normals, lookup });
    }
  }
  for (const d of deformers)
    if (d.kind === "BlendShape") {
      for (const c of d.connected("Deformer")) channel(c, c.connected("Geometry"));
    }
  for (const node of g.all("Shape")) {
    const shape = new FbxObject(node);
    shape.properties.set("DeformPercent", [m.properties.get(shape.name)?.[0] ?? 0]);
    channel(shape, [shape]);
  }
  function attributes(control: number[], attributes: Record<string, number>) {
    bones?.(control, attributes);
    if (!targets.length) return;
    return targets.map(({ positions, normals, lookup }) => {
      const delta = (data: number[], transform: Matrix3) => {
        const values = new Float32Array(control.length * 3),
          p = new Vector3();
        control.forEach((v, i) => {
          const j = lookup.size ? lookup.get(v) : v;
          if (j !== undefined)
            p.fromArray(data, j * 3)
              .applyMatrix3(transform)
              .toArray(values, i * 3);
        });
        return values;
      };
      return {
        POSITION: glb.data(delta(positions, vector), "VEC3", "position"),
        ...(normals.length ? { NORMAL: glb.data(delta(normals, normal), "VEC3") } : {}),
      };
    });
  }
  const extras = shapes.length
    ? {
        weights: shapes.map((s) => weightAt(s, s.channel.number("DeformPercent"))),
        extras: { targetNames: shapes.map((s) => s.name) },
      }
    : {};
  return { attributes, extras, shapes };
}
