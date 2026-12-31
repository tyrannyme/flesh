export type Primitive = {
  attributes: Record<string, number>;
  indices?: number;
  material?: number;
  mode?: number;
  targets?: Record<string, number>[];
};
export type TextureInfo = {
  index: number;
  texCoord?: number;
  extensions?: {
    KHR_texture_transform?: {
      texCoord?: number;
      scale?: number[];
      rotation?: number;
      offset?: number[];
    };
  };
};
export type Material = {
  name?: string;
  alphaMode?: string;
  emissiveFactor?: number[];
  normalTexture?: TextureInfo;
  occlusionTexture?: TextureInfo;
  emissiveTexture?: TextureInfo;
  pbrMetallicRoughness?: {
    baseColorFactor?: number[];
    baseColorTexture?: TextureInfo;
    metallicRoughnessTexture?: TextureInfo;
    roughnessFactor?: number;
    metallicFactor?: number;
  };
  extensions?: Record<string, Record<string, unknown>>;
};
type Sparse = {
  count: number;
  indices: { bufferView: number; byteOffset?: number; componentType: number };
  values: { bufferView: number; byteOffset?: number };
};
type Model = {
  scene?: number;
  scenes?: Array<{ name?: string; nodes?: number[] }>;
  nodes: {
    name?: string;
    mesh?: number;
    skin?: number;
    children?: number[];
    matrix?: number[];
    translation?: number[];
    rotation?: number[];
    scale?: number[];
    extensions?: { EXT_mesh_gpu_instancing?: unknown };
    weights?: number[];
  }[];
  accessors?: Array<{
    bufferView?: number;
    byteOffset?: number;
    componentType?: number;
    normalized?: boolean;
    type?: string;
    sparse?: unknown;
    count?: number;
    min?: number[];
    max?: number[];
  }>;
  images?: { name?: string; bufferView?: number; uri?: string; mimeType?: string }[];
  bufferViews?: Array<{
    buffer?: number;
    byteOffset?: number;
    byteLength?: number;
    byteStride?: number;
  }>;

  meshes: {
    name?: string;
    primitives: Primitive[];
    weights?: number[];
    extras?: { targetNames?: string[] };
  }[];
  skins?: { name?: string; joints: number[]; inverseBindMatrices?: number }[];
  materials?: Material[];
  textures?: {
    source?: number;
    sampler?: number;
    extensions?: Record<string, { source: number }>;
  }[];
  samplers?: { wrapS?: number; wrapT?: number }[];
  buffers?: { uri?: string }[];
  animations?: {
    name?: string;
    extras?: { loop?: boolean };
    channels: { sampler: number; target: { node: number; path: string } }[];
    samplers: { input: number; output: number; interpolation?: string }[];
  }[];
  extensionsRequired?: string[];
};

export function embedded(uri: string) {
  if (!/^data:[^,]*;base64,/.test(uri)) throw new Error("Embed the buffer or texture in the GLB.");
  return Buffer.from(uri.slice(uri.indexOf(",") + 1), "base64");
}

export class Input {
  model: Model;
  buffers: Uint8Array[];
  constructor(bytes: Uint8Array) {
    const { document, binary } = parseGlb(bytes);
    this.model = document as Model;
    this.buffers = (this.model.buffers ?? [{}]).map(({ uri }) =>
      uri ? embedded(uri) : (binary ?? new Uint8Array()),
    );
    for (const extension of this.model.extensionsRequired ?? []) {
      if (
        !/^(KHR_(mesh_quantization|materials_.*|texture_transform|lights_punctual)|EXT_texture_webp|OMI_physics_.*)$/.test(
          extension,
        )
      )
        throw new Error(`This GLB requires ${extension}. Export a GLB without that extension.`);
    }
  }
  view(index: number) {
    const view = this.model.bufferViews?.[index];
    if (!view) throw new Error(`Missing buffer view ${index}.`);
    const data = this.buffers[view.buffer ?? 0];
    const start = view.byteOffset ?? 0,
      end = start + (view.byteLength ?? 0);
    if (!data || start < 0 || end > data.length || end <= start)
      throw new Error(`Incomplete buffer view ${index}.`);
    return data.subarray(start, end);
  }
  // A sparse accessor replaces whole rows, possibly in an all-zero base.
  read(index: number, width: number, count?: number) {
    const a = this.model.accessors?.[index];
    const length = a?.count;
    if (
      !a ||
      !length ||
      length < 1 ||
      !Number.isSafeInteger(length) ||
      length * width > 100_000_000 ||
      (count !== undefined && length !== count) ||
      a.type !==
        ({ 1: "SCALAR", 2: "VEC2", 3: "VEC3", 4: "VEC4", 16: "MAT4" } as Record<number, string>)[
          width
        ]
    )
      throw new Error(
        `Expected ${count ?? "valid"} rows of width ${width} in accessor ${index}. Export the mesh again.`,
      );
    const readRows = (item: NonNullable<typeof a>) => {
      const source = item.bufferView!;
      const view = this.model.bufferViews?.[source];
      const rows = accessorView(
        {
          accessors: [{ ...item, bufferView: 0, sparse: undefined }],
          bufferViews: [{ ...view, buffer: 0, byteOffset: 0 }],
        },
        this.view(source),
        0,
      );
      if (!rows || rows.stride < rows.elementBytes || rows.start < 0)
        throw new Error(`Incomplete accessor ${index}.`);
      return rows.read;
    };
    const get = a.bufferView === undefined ? undefined : readRows(a);
    const data = new Float64Array(length * width);
    if (get) {
      for (let row = 0, k = 0; row < length; row++)
        for (let c = 0; c < width; c++) data[k++] = get(row, c);
    }
    if (a.sparse) {
      const { indices, values, count: n } = a.sparse as Sparse;
      if (n > length) throw new Error(`Too many sparse values in accessor ${index}.`);
      const at = readRows({ ...indices, count: n, type: "SCALAR" });
      const get = readRows({ ...a, byteOffset: 0, ...values, count: n });
      let last = -1;
      for (let j = 0; j < n; j++) {
        const row = at(j, 0);
        if (!Number.isInteger(row) || row <= last || row >= length)
          throw new Error(`Bad sparse index in accessor ${index}.`);
        last = row;
        for (let c = 0; c < width; c++) data[row * width + c] = get(j, c);
      }
    }
    if (!data.every(Number.isFinite))
      throw new Error(`Non-finite value in accessor ${index}. Export finite numbers.`);
    return data;
  }
}

/** Read GLB chunks without loading geometry, fetching URLs, or allocating a renderer. */
function parseGlb(bytes: Uint8Array): { document: unknown; binary?: Uint8Array } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 20 || view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2)
    throw new Error("This file is not a glTF 2 GLB.");
  if (view.getUint32(8, true) !== bytes.length) throw new Error("The GLB file is incomplete.");
  let document: unknown;
  let binary: Uint8Array | undefined;
  for (let offset = 12; offset < bytes.length;) {
    if (offset + 8 > bytes.length) throw new Error("The GLB chunk header is incomplete.");
    const length = view.getUint32(offset, true);
    const kind = view.getUint32(offset + 4, true);
    offset += 8;
    if (length % 4 !== 0 || length > bytes.length - offset)
      throw new Error("Invalid GLB chunk size.");
    const chunk = bytes.subarray(offset, offset + length);
    if (kind === 0x4e4f534a && !document) document = JSON.parse(new TextDecoder().decode(chunk));
    if (kind === 0x004e4942 && !binary) binary = chunk;
    offset += length;
  }
  if (!document || typeof document !== "object" || Array.isArray(document))
    throw new Error("The GLB has no valid JSON manifest.");
  return { document, ...(binary ? { binary } : {}) };
}

function validIndex(value: number | undefined, length: number): value is number {
  return Number.isInteger(value) && value !== undefined && value >= 0 && value < length;
}

const componentBytes: Record<number, number> = {
  5120: 1,
  5121: 1,
  5122: 2,
  5123: 2,
  5125: 4,
  5126: 4,
};
const typeWidths: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

type AccessorView = {
  count: number;
  width: number;
  start: number;
  stride: number;
  elementBytes: number;
  /** One component of one element, read straight from the binary chunk. */
  read: (element: number, component: number) => number;
};

/** Reads an accessor in place; undefined for sparse, external or malformed data. */
function accessorView(
  document: Pick<Model, "bufferViews" | "accessors">,
  binary: Uint8Array | undefined,
  index: number | undefined,
): AccessorView | undefined {
  if (!binary || !validIndex(index, document.accessors?.length ?? 0)) return undefined;
  const accessor = document.accessors![index]!;
  const type = accessor.componentType ?? 0;
  const size = componentBytes[type];
  const width = typeWidths[accessor.type ?? ""];
  if (!size || !width || accessor.sparse) return undefined;
  if (!validIndex(accessor.bufferView, document.bufferViews?.length ?? 0)) return undefined;
  const view = document.bufferViews![accessor.bufferView]!;
  const stride = view.byteStride ?? size * width;
  const viewStart = view.byteOffset ?? 0;
  const start = viewStart + (accessor.byteOffset ?? 0);
  const count = accessor.count ?? 0;
  if (
    (view.buffer ?? 0) !== 0 ||
    !Number.isSafeInteger(count) ||
    count <= 0 ||
    viewStart + (view.byteLength ?? 0) > binary.length ||
    start + (count - 1) * stride + size * width > viewStart + (view.byteLength ?? 0)
  )
    return undefined;
  const data = new DataView(binary.buffer, binary.byteOffset + start);
  const get: (offset: number) => number =
    type === 5126
      ? (offset) => data.getFloat32(offset, true)
      : type === 5125
        ? (offset) => data.getUint32(offset, true)
        : type === 5123
          ? (offset) => data.getUint16(offset, true)
          : type === 5122
            ? (offset) => data.getInt16(offset, true)
            : type === 5121
              ? (offset) => data.getUint8(offset)
              : (offset) => data.getInt8(offset);
  // Normalized integers map to 0..1, or -1..1 when signed.
  const scale = accessor.normalized
    ? { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[type]
    : undefined;
  const read = scale
    ? (element: number, component: number) =>
        Math.max(get(element * stride + component * size) / scale, -1)
    : (element: number, component: number) => get(element * stride + component * size);
  return { count, width, read, start, stride, elementBytes: size * width };
}
