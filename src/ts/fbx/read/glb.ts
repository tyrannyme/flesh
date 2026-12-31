export function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new Error(reason);
}

export const maxModelBytes = 80 * 1024 * 1024;
/**
 * How deep nodes may hang from each other, and how many vertices and triangle corners a model may
 * draw in all. A small file can ask for far more than it holds: the same part a million times over.
 */
const maxDepth = 1000;
const maxDrawn = 50_000_000;

const list = (value: unknown): any[] => (Array.isArray(value) ? value : []);

/**
 * Whether the nodes are trees, as glTF asks. Where a node hangs from two others, or from itself,
 * those who walk the tree take ages or never end.
 */
function nodesAreTrees({ nodes, scenes }: any): boolean {
  // By name, as "1" finds the same node as 1.
  const parents = new Map<string, string>();
  for (const [index, node] of list(nodes).entries())
    for (const child of list(node?.children)) {
      if (parents.has(String(child))) return false;
      parents.set(String(child), String(index));
    }
  const depths = new Map<string, number>();
  for (let index = 0; index < list(nodes).length; index++) {
    const above: string[] = [];
    let at: string | undefined = String(index);
    for (; at !== undefined && !depths.has(at); at = parents.get(at))
      if (above.push(at) > maxDepth) return false;
    let depth = at === undefined ? 0 : depths.get(at)!;
    for (const node of above.reverse()) depths.set(node, ++depth);
    if (depth > maxDepth) return false;
  }
  return list(scenes).every(
    (scene) => new Set(list(scene?.nodes).map(String)).size === list(scene?.nodes).length,
  );
}

/** How many vertices and triangle corners the nodes draw, and how many the file leaves as zeros. */
function drawnBy({ nodes, meshes, accessors }: any): number {
  const size = (accessor: any) => Math.max(0, Number(accessor?.count) || 0);
  const ofMesh = list(meshes).map((mesh) =>
    list(mesh?.primitives).reduce(
      (sum, primitive) =>
        sum +
        size(accessors?.[primitive?.attributes?.POSITION]) +
        size(accessors?.[primitive?.indices]),
      0,
    ),
  );
  const drawn = list(nodes).reduce((sum, node) => sum + (ofMesh[node?.mesh] ?? 0), 0);
  return list(accessors).reduce(
    (sum, accessor) => sum + (accessor?.bufferView === undefined ? size(accessor) : 0),
    drawn,
  );
}

export function writeGlb(document: unknown, binary?: Uint8Array): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(document));
  const jsonLength = Math.ceil(json.length / 4) * 4;
  const binaryLength = binary ? Math.ceil(binary.length / 4) * 4 : 0;
  const total = 12 + 8 + jsonLength + (binary ? 8 + binaryLength : 0);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  out.set(json, 20);
  out.fill(0x20, 20 + json.length, 20 + jsonLength);
  if (binary) {
    view.setUint32(20 + jsonLength, binaryLength, true);
    view.setUint32(24 + jsonLength, 0x004e4942, true);
    out.set(binary, 28 + jsonLength);
  }
  return out;
}

type Node = {
  name: string;
  children?: number[];
  mesh?: number;
  skin?: number;
  matrix?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
};

/** Each accessor owns a tightly packed, four-byte aligned view. */
export class Glb {
  leftOut = new Set<string>();
  extensions = new Set<string>();
  nodes: Node[] = [];
  roots: number[] = [];
  meshes: object[] = [];
  materials: object[] = [];
  images: object[] = [];
  textures: object[] = [];
  samplers: object[] = [];
  skins: object[] = [];
  animations: object[] = [];
  private views: object[] = [];
  private accessors: object[] = [];
  private chunks: Uint8Array[] = [];
  private length = 0;

  view(bytes: Uint8Array, target?: number) {
    const offset = this.length;
    this.length += Math.ceil(bytes.byteLength / 4) * 4;
    check(
      this.length <= maxModelBytes && this.views.length < 100000,
      "The converted model is too large. Split it into smaller models.",
    );
    this.chunks.push(bytes);
    return (
      this.views.push({ buffer: 0, byteOffset: offset, byteLength: bytes.byteLength, target }) - 1
    );
  }

  data(
    values: ArrayLike<number>,
    type: "SCALAR" | "VEC2" | "VEC3" | "VEC4" | "MAT4",
    kind: "position" | "attribute" | "joint" | "index" | "time" | "other" = "attribute",
  ) {
    const width = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type];
    const count = values.length / width;
    check(
      count > 0 && Number.isInteger(count) && values.length <= maxModelBytes / 2,
      "Invalid vertex or key count.",
    );
    const numbers =
      kind === "joint"
        ? new Uint16Array(values)
        : kind === "index"
          ? new Uint32Array(values)
          : new Float32Array(values);
    const min = Array<number>(width).fill(Infinity),
      max = min.map(() => -Infinity);
    for (let i = 0; i < numbers.length; i++) {
      const n = numbers[i]!,
        j = i % width;
      check(Number.isFinite(n), "A vertex or key is not a finite number.");
      min[j] = Math.min(min[j]!, n);
      max[j] = Math.max(max[j]!, n);
    }
    const bufferView = this.view(
      new Uint8Array(numbers.buffer),
      kind === "index"
        ? 34963
        : ["attribute", "position", "joint"].includes(kind)
          ? 34962
          : undefined,
    );
    return (
      this.accessors.push({
        type,
        count,
        componentType: kind === "joint" ? 5123 : kind === "index" ? 5125 : 5126,
        bufferView,
        ...(kind === "position" || kind === "time" ? { min, max } : {}),
      }) - 1
    );
  }

  finish() {
    check(this.meshes.length, "The model contains no meshes.");
    const { nodes, meshes, materials, images, textures, samplers, skins, animations } = this;
    const lists = Object.fromEntries(
      Object.entries({
        nodes,
        meshes,
        materials,
        images,
        textures,
        samplers,
        skins,
        animations,
      }).filter(([, list]) => list.length),
    );
    const document = {
      asset: { version: "2.0", generator: "flesh" },
      scene: 0,
      scenes: [{ nodes: this.roots }],
      ...lists,
      ...(this.extensions.size
        ? { extensionsUsed: [...this.extensions], extensionsRequired: [...this.extensions] }
        : {}),
      buffers: [{ byteLength: this.length }],
      bufferViews: this.views,
      accessors: this.accessors,
    };
    const bin = Buffer.alloc(this.length);
    let at = 0;
    for (const chunk of this.chunks) {
      bin.set(chunk, at);
      at += Math.ceil(chunk.byteLength / 4) * 4;
    }
    const bytes = writeGlb(document, bin);
    check(
      bytes.length <= maxModelBytes,
      "The converted model is over 80 MB. Split it into smaller models.",
    );
    check(nodesAreTrees(document), "FBX parts form a cycle, have several parents or exceed 1000 levels.");
    check(drawnBy(document) <= maxDrawn, "Split the model into fewer than 50 million vertices and corners.");
    return bytes;
  }
}
