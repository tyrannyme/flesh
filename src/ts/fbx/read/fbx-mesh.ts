import { Matrix3, Matrix4, ShapeUtils, Vector2, Vector3 } from "../math.js";
import { maths } from "../../kernel.ts";
import { triangulated } from "../../triangles.ts";
import { FbxObject, type RecordNode } from "./fbx-tree.ts";
import type { deform } from "./fbx-deform.ts";
import { check, Glb } from "./glb.ts";

// FBX colour layers use sRGB (as in FBXLoader). glTF stores linear RGB.
const pow = maths("pow");
function linear(value: number, channel: number) {
  const v = Math.min(1, Math.max(0, value));
  return channel === 3 ? v : v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4);
}
const invalid = "Invalid FBX polygon or vertex index.";
function layer(node: RecordNode, key: string, width: number) {
  const data = node.numbers(key);
  const mapping = node.text("MappingInformationType");
  const ids = node.numbers(key === "Colors" ? "ColorIndex" : key + "Index");
  return (vertex: number, corner: number, face: number) => {
    const at =
      mapping === "ByPolygonVertex"
        ? corner
        : mapping === "ByPolygon"
          ? face
          : mapping === "AllSame"
            ? 0
            : vertex;
    const id = ids.length ? ids[at] : at;
    if (id === -1) return Array<number>(width).fill(0);
    check(
      id !== undefined && Number.isInteger(id) && id >= 0 && (id + 1) * width <= data.length,
      "Invalid " + key + " index.",
    );
    return data.slice(id * width, (id + 1) * width);
  };
}

// Join corners across a smooth edge, keeping separate normals on hard edges.
function generatedNormals(
  g: FbxObject,
  points: number[],
  next: Int32Array,
  face: Int32Array,
  flat: Vector3[],
) {
  const layer = g.get("LayerElementSmoothing"),
    smooth = layer?.numbers("Smoothing");
  if (!smooth?.length) return (c: number) => flat[face[c]!]!;
  const root = Int32Array.from(next, (_, i) => i);
  function find(i: number): number {
    while (root[i] !== i) {
      root[i] = root[root[i]!]!;
      i = root[i]!;
    }
    return i;
  }
  const pair = (c: number) => {
    const a = points[c]!,
      b = points[next[c]!]!;
    return Math.min(a, b) * 0x1000000 + Math.max(a, b);
  };
  const byEdge = layer!.text("MappingInformationType") === "ByEdge";
  const soft = new Set<number>();
  if (byEdge)
    g.numbers("Edges").forEach((c, i) => {
      if (smooth[i]) soft.add(pair(c));
    });
  const edges = new Map<number, number>();
  for (let c = 0; c < points.length; c++) {
    const k = pair(c),
      other = edges.get(k);
    if (other !== undefined && (byEdge ? soft.has(k) : (smooth[face[c]!] ?? 0) & (smooth[face[other]!] ?? 0))) {
      const same = points[c] === points[other];
      root[find(c)] = find(same ? other : next[other]!);
      root[find(next[c]!)] = find(same ? next[other]! : other);
    }
    edges.set(k, c);
  }
  const sums = new Map<number, Vector3>();
  for (let c = 0; c < points.length; c++) {
    const id = find(c);
    if (!sums.has(id)) sums.set(id, new Vector3());
    sums.get(id)!.add(flat[face[c]!]!);
  }
  return (c: number) => sums.get(find(c))!;
}

export function geometry(
  glb: Glb,
  g: FbxObject,
  transform: Matrix4,
  materials: FbxObject[],
  deformAttributes: ReturnType<typeof deform>["attributes"],
  material: (m: FbxObject, sets: string[]) => number,
) {
  const vertices = g.numbers("Vertices"),
    indices = g.numbers("PolygonVertexIndex");
  check(
    vertices.length % 3 === 0 && vertices.length && indices.length && indices.length <= 1200000,
    invalid,
  );
  const points = indices.map((i) => (i < 0 ? -1 - i : i));
  check(
    points.every((i) => Number.isInteger(i) && i >= 0 && i < vertices.length / 3),
    invalid,
  );
  const position = (v: number) => new Vector3().fromArray(vertices, 3 * v);
  const normals = g.get("LayerElementNormal");
  const normal = normals && layer(normals, "Normals", 3);
  const uv = g.all("LayerElementUV").filter((l) => l.get("UV")?.values.length),
    colors = g.all("LayerElementColor").filter((l) => l.get("Colors")?.values.length);
  check(
    uv.length + colors.length <= 32 &&
      points.length * (8 + uv.length * 2 + colors.length * 4) < 16000000,
    "Too many FBX vertex attributes.",
  );
  const sets = uv.map((n) => n.text("Name"));
  const maps = uv.map((n) => layer(n, "UV", 2)),
    paint = colors.map((n) => layer(n, "Colors", 4));
  const slots = g.get("LayerElementMaterial")?.numbers("Materials") ?? [];
  const face = new Int32Array(points.length),
    next = new Int32Array(points.length),
    flat: Vector3[] = [];
  // 6.x can link textures to a model and assign them by polygon,
  // independently of the material index (LayerElementTexture).
  const legacy = g.connected("Texture");
  const layers = legacy.length
    ? g.children
        .filter((l) => l.key.startsWith("LayerElement") && l.key.includes("Texture"))
        .map((l) => ({
          property: l.key === "LayerElementTexture" ? "DiffuseColor" : l.key,
          ids: l.numbers("TextureId"),
        }))
    : [];
  check(
    layers.length <= 32 && layers.length * points.length < 16000000,
    "Too many texture layers.",
  );
  const groups = new Map<string, { corners: number[]; m: FbxObject | undefined }>();
  let collapsed = 0,
    start = 0,
    work = 0;
  for (let end = 0; end < indices.length; end++) {
    if (indices[end]! >= 0) continue;
    const count = end - start + 1;
    check(count >= 3, invalid);
    const id = flat.length,
      slot = slots[slots.length === 1 ? 0 : id] ?? 0;
    const ids = layers.map((l) => l.ids[l.ids.length === 1 ? 0 : id] ?? -1);
    const key = [slot, ...ids].join(",");
    if (!groups.has(key)) {
      let m = materials[slot];
      if (ids.some((i) => i >= 0)) {
        const source = m ?? g;
        source.spend(source.links.length + source.children.length);
        m = new FbxObject(source);
        m.id = JSON.stringify([g.id, key]);
        m.links = [...(materials[slot]?.links ?? [])];
        for (const [i, n] of ids.entries())
          if (n >= 0) {
            check(legacy[n], "Missing FBX texture layer.");
            m.links.push({ object: legacy[n], property: layers[i]!.property });
          }
      }
      groups.set(key, { corners: [], m });
      check(groups.size <= 10000, "Too many material slots.");
    }
    const triangles = groups.get(key)!.corners;
    const n = new Vector3(),
      a = position(points[start]!);
    for (let c = start; c <= end; c++) {
      next[c] = c < end ? c + 1 : start;
      face[c] = id;
      if (c > start && c < end)
        n.add(
          position(points[c]!)
            .sub(a)
            .cross(position(points[c + 1]!).sub(a)),
        );
    }
    flat.push(n.normalize());
    if (count === 3) triangles.push(start, start + 1, end);
    else {
      // Project onto the largest area plane. Three triangulates with Mapbox Earcut.
      work += count * count;
      check(work < 100000000, "Split very large FBX polygons into triangles.");
      const { x, y, z } = n;
      const drop =
        Math.abs(x) > Math.abs(y)
          ? Math.abs(x) > Math.abs(z)
            ? 0
            : 2
          : Math.abs(y) > Math.abs(z)
            ? 1
            : 2;
      const ring = points
        .slice(start, end + 1)
        .map(
          (v) =>
            new Vector2(vertices[3 * v + ((drop + 1) % 3)], vertices[3 * v + ((drop + 2) % 3)]),
        );
      const triangles2d = ShapeUtils.triangulateShape(ring, []);
      if (count === 4 && triangles2d.length !== 2) {
        // A warped quad may cross itself or lose a corner only in projection.
        // Keep the original corner numbers for UV seams, skin weights and morphs.
        const quad = points.slice(start, end + 1).map(position);
        const { corners } = triangulated({
          co: Float64Array.from(quad.flatMap((v) => v.toArray())),
          starts: Int32Array.of(0, 4),
          corners: Int32Array.of(0, 1, 2, 3),
          layers: [],
        });
        const before = triangles.length;
        for (let i = 0; i < corners.length; i += 3) {
          const a = corners[i]!, b = corners[i + 1]!, c = corners[i + 2]!;
          const ab = new Vector3().subVectors(quad[b]!, quad[a]!);
          const ac = new Vector3().subVectors(quad[c]!, quad[a]!);
          if (ab.cross(ac).lengthSq()) triangles.push(start + a, start + b, start + c);
        }
        collapsed += 2 - (triangles.length - before) / 3;
      } else {
        check(
          triangles2d.length === count - 2,
          "A polygon could not be triangulated. Triangulate it before export.",
        );
        for (const [i, j, k] of triangles2d)
          triangles.push(
            start + i!,
            start + (n.getComponent(drop) < 0 ? k : j)!,
            start + (n.getComponent(drop) < 0 ? j : k)!,
          );
      }
    }
    start = end + 1;
  }
  check(start === indices.length, invalid);
  const generated = normal ? undefined : generatedNormals(g, points, next, face, flat);
  const normalMatrix = new Matrix3().getNormalMatrix(transform);
  const flip = transform.determinant() < 0;
  const primitives = [];
  for (const { m, corners } of groups.values()) {
    if (!corners.length) continue;
    const unique = new Map<string, number>(),
      control: number[] = [],
      order: number[] = [],
      positions: number[] = [],
      directions: number[] = [];
    const coords = maps.map(() => [] as number[]),
      rgba = paint.map(() => [] as number[]);
    for (const c of corners) {
      const v = points[c]!,
        f = face[c]!;
      const n = normal ? new Vector3(...normal(v, c, f)) : generated!(c).clone();
      if (!n.lengthSq()) n.copy(flat[f]!);
      if (!n.lengthSq()) n.set(0, 1, 0);
      n.applyNormalMatrix(normalMatrix);
      check(n.lengthSq() > 0, "Singular geometric transform.");
      const t = maps.map((read) => read(v, c, f)),
        colors = paint.map((read) => read(v, c, f));
      const key = [v, ...n.toArray(), ...t, ...colors].join(",");
      let index = unique.get(key);
      if (index === undefined) {
        index = unique.size;
        unique.set(key, index);
        control.push(v);
        positions.push(...position(v).applyMatrix4(transform).toArray());
        directions.push(...n.toArray());
        t.forEach(([u, v], i) => coords[i]!.push(u!, 1 - v!));
        colors.forEach((color, i) => rgba[i]!.push(...color.map(linear)));
      }
      order.push(index);
    }
    if (flip)
      for (let i = 0; i < order.length; i += 3) [order[i], order[i + 1]] = [order[i + 1]!, order[i]!];
    const attributes: Record<string, number> = {
      POSITION: glb.data(positions, "VEC3", "position"),
      NORMAL: glb.data(directions, "VEC3"),
    };
    coords.forEach((t, i) => (attributes["TEXCOORD_" + i] = glb.data(t, "VEC2")));
    rgba.forEach((t, i) => (attributes["COLOR_" + i] = glb.data(t, "VEC4")));
    if (m && !coords.length && m.connected("Texture").length)
      attributes.TEXCOORD_0 = glb.data(new Float32Array(control.length * 2), "VEC2");
    primitives.push({
      attributes,
      targets: deformAttributes(control, attributes),
      indices: glb.data(order, "SCALAR", "index"),
      material: m ? material(m, sets) : undefined,
    });
  }
  if (collapsed)
    glb.leftOut.add(`${g.name || "Mesh"} omitted ${collapsed} zero-area triangle${collapsed === 1 ? "" : "s"} from collapsed quads.`);
  check(primitives.length, "All faces collapsed. Remove zero-area faces before export.");
  return primitives;
}
