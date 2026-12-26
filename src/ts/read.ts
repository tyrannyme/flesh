import zlib from "node:zlib";
import type { Part } from "./glb.ts";
import { COLOR, MATERIAL, NORMAL, UV, type Layer } from "./kernel.ts";
import { material, linear, Shape } from "./shape.ts";

interface Pixels {
  width: number;
  height: number;
  /** Red, green, blue and alpha, as stored. */
  rgba: Uint8Array;
}

/** A binary glTF file as parts, with its colours and textures as colours at the corners. */
export function read(file: Uint8Array): Part[] {
  const head = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (file.length < 20 || head.getUint32(0, true) !== 0x46546c67) throw new Error("This is not a GLB file.");
  const size = head.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + size)));
  const data = file.subarray(28 + size);
  const view = (at: number) => {
    const v = json.bufferViews[at];
    return { bytes: data.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength), stride: v.byteStride as number | undefined };
  };
  const numbers = (at: number): Float64Array => {
    const a = json.accessors[at];
    if (a.sparse || a.bufferView === undefined) throw new Error("This GLB has sparse data, which can't be read yet.");
    const wide = ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 } as Record<string, number>)[a.type]!;
    const { bytes, stride } = view(a.bufferView);
    const from = new DataView(bytes.buffer, bytes.byteOffset + (a.byteOffset ?? 0));
    const kind = a.componentType as number;
    const each = kind === 5126 || kind === 5125 ? 4 : kind === 5123 || kind === 5122 ? 2 : 1;
    const out = new Float64Array(a.count * wide);
    const top = a.normalized ? { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[kind]! : 1;
    for (let i = 0; i < a.count; i++)
      for (let k = 0; k < wide; k++) {
        const p = i * (stride ?? each * wide) + k * each;
        const x =
          kind === 5126 ? from.getFloat32(p, true) : kind === 5125 ? from.getUint32(p, true) : kind === 5123 ? from.getUint16(p, true)
          : kind === 5122 ? from.getInt16(p, true) : kind === 5121 ? from.getUint8(p) : from.getInt8(p);
        out[i * wide + k] = x / top;
      }
    return out;
  };
  const images = new Map<number, Pixels>();
  const image = (at: number): Pixels => {
    if (!images.has(at)) images.set(at, unpng(view(json.images[at].bufferView).bytes));
    return images.get(at)!;
  };
  const looks = (json.materials ?? []).map((m: any) => {
    const pbr = m.pbrMetallicRoughness ?? {};
    const strength = m.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1;
    const base = pbr.baseColorFactor ?? [1, 1, 1, 1];
    const texture = pbr.baseColorTexture ? json.textures[pbr.baseColorTexture.index] : undefined;
    return {
      base,
      id: material({ rough: pbr.roughnessFactor ?? 1, metal: pbr.metallicFactor ?? 1, glow: (m.emissiveFactor ?? [0, 0, 0]).map((x: number) => x * strength) as [number, number, number], glass: m.alphaMode === "BLEND" ? 1 - base[3] : 0 }),
      image: texture ? (texture.source as number) : undefined,
      hard: texture ? json.samplers?.[texture.sampler]?.magFilter === 9728 : false,
    };
  });

  const shape = (at: number): Shape => {
    const co: number[] = [];
    const corners: number[] = [];
    const colors: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const mats: number[] = [];
    let bent = true;
    const seen = new Map<string, number>();
    for (const p of json.meshes[at].primitives) {
      if ((p.mode ?? 4) !== 4) continue;
      const pos = numbers(p.attributes.POSITION);
      const nor = p.attributes.NORMAL === undefined ? undefined : numbers(p.attributes.NORMAL);
      const col = p.attributes.COLOR_0 === undefined ? undefined : numbers(p.attributes.COLOR_0);
      const cw = col ? col.length / (pos.length / 3) : 0;
      const uv = p.attributes.TEXCOORD_0 === undefined ? undefined : numbers(p.attributes.TEXCOORD_0);
      const order = p.indices === undefined ? Float64Array.from({ length: pos.length / 3 }, (_, i) => i) : numbers(p.indices);
      const look = looks[p.material ?? -1] ?? { base: [0.8, 0.8, 0.8, 1], id: 0, image: undefined, hard: false };
      if (!nor) bent = false;
      // Vertices were split where normals or colours change. Put them back together by place.
      const place = Array.from({ length: pos.length / 3 }, (_, i) => {
        const key = `${pos[i * 3]},${pos[i * 3 + 1]},${pos[i * 3 + 2]}`;
        let v = seen.get(key);
        if (v === undefined) {
          seen.set(key, (v = co.length / 3));
          co.push(pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!);
        }
        return v;
      });
      for (let t = 0; t + 2 < order.length; t += 3) {
        const three = [order[t]!, order[t + 1]!, order[t + 2]!];
        if (new Set(three.map((i) => place[i]!)).size < 3) continue;
        mats.push(look.id);
        for (const i of three) {
          corners.push(place[i]!);
          if (nor) normals.push(nor[i * 3]!, nor[i * 3 + 1]!, nor[i * 3 + 2]!);
          uvs.push(uv?.[i * 2] ?? 0, 1 - (uv?.[i * 2 + 1] ?? 0));
          const paint = look.image === undefined || !uv ? [1, 1, 1] : sample(image(look.image), uv[i * 2]!, uv[i * 2 + 1]!);
          for (let k = 0; k < 3; k++) colors.push(look.base[k]! * (col ? col[i * cw + k]! : 1) * paint[k]!);
          colors.push(1);
        }
      }
    }
    const layer = (id: number, on: 1 | 2, width: number, mixes: boolean, data: number[]): Layer => ({ id, on, width, mixes, data: Float64Array.from(data) });
    return new Shape({
      co: Float64Array.from(co),
      starts: Int32Array.from({ length: mats.length + 1 }, (_, i) => i * 3),
      corners: Int32Array.from(corners),
      layers: [layer(COLOR, 2, 4, true, colors), layer(UV, 2, 2, true, uvs), layer(MATERIAL, 1, 1, false, mats), ...(bent ? [layer(NORMAL, 2, 3, true, normals)] : [])],
    });
  };

  // Shapes hold where they are in the model, so every node's own move goes into its points.
  const node = (at: number, above: Matrix): Part => {
    const n = json.nodes[at];
    const here = times(above, n.matrix ? turned(n.matrix) : compose(n.translation, n.rotation, n.scale));
    return {
      name: n.name ?? `Part ${at}`,
      ...(n.mesh === undefined ? {} : { shape: shape(n.mesh).matrix(here) }),
      parts: (n.children ?? []).map((c: number) => node(c, here)),
    };
  };
  return json.scenes[json.scene ?? 0].nodes.map((n: number) => node(n, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]));
}

type Matrix = readonly number[];
const turned = (m: number[]): Matrix => [0, 1, 2].flatMap((r) => [m[r]!, m[4 + r]!, m[8 + r]!, m[12 + r]!]);
const times = (a: Matrix, b: Matrix): Matrix =>
  [0, 1, 2].flatMap((r) => [0, 1, 2, 3].map((c) => a[r * 4]! * b[c]! + a[r * 4 + 1]! * b[4 + c]! + a[r * 4 + 2]! * b[8 + c]! + (c === 3 ? a[r * 4 + 3]! : 0)));
function compose([x, y, z]: number[] = [0, 0, 0], [a, b, c, d]: number[] = [0, 0, 0, 1], [sx, sy, sz]: number[] = [1, 1, 1]): Matrix {
  return [
    (1 - 2 * (b! * b! + c! * c!)) * sx!, 2 * (a! * b! - c! * d!) * sy!, 2 * (a! * c! + b! * d!) * sz!, x!,
    2 * (a! * b! + c! * d!) * sx!, (1 - 2 * (a! * a! + c! * c!)) * sy!, 2 * (b! * c! - a! * d!) * sz!, y!,
    2 * (a! * c! - b! * d!) * sx!, 2 * (b! * c! + a! * d!) * sy!, (1 - 2 * (a! * a! + b! * b!)) * sz!, z!,
  ];
}

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));
/** The nearest pixel's colour, as light. */
function sample(p: Pixels, u: number, v: number): readonly number[] {
  const x = Math.min(Math.floor((u - Math.floor(u)) * p.width), p.width - 1);
  const y = Math.min(Math.floor((v - Math.floor(v)) * p.height), p.height - 1);
  const k = (y * p.width + x) * 4;
  return linear(`#${HEX[p.rgba[k]!]}${HEX[p.rgba[k + 1]!]}${HEX[p.rgba[k + 2]!]}`);
}

/** The pixels of a PNG, 8 or 16 bits deep. */
export function unpng(file: Uint8Array): Pixels {
  const head = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (head.getUint32(0) !== 0x89504e47) throw new Error("This picture is not a PNG.");
  let [width, height, depth, kind] = [0, 0, 0, 0];
  let palette = new Uint8Array();
  let clear = new Uint8Array();
  const packed: Uint8Array[] = [];
  for (let at = 8; at < file.length; ) {
    const n = head.getUint32(at);
    const name = String.fromCharCode(...file.subarray(at + 4, at + 8));
    const body = file.subarray(at + 8, at + 8 + n);
    if (name === "IHDR") {
      [width, height, depth, kind] = [head.getUint32(at + 8), head.getUint32(at + 12), body[8]!, body[9]!];
      if (body[12] || (depth !== 8 && depth !== 16)) throw new Error(`This PNG is ${body[12] ? "interlaced" : `${depth} bits deep`}, which can't be read yet.`);
    } else if (name === "PLTE") palette = body.slice();
    else if (name === "tRNS") clear = body.slice();
    else if (name === "IDAT") packed.push(body);
    at += n + 12;
  }
  const raw = zlib.inflateSync(Buffer.concat(packed));
  const parts = [1, 0, 3, 1, 2, 0, 4][kind]!;
  const step = (parts * depth) / 8;
  const line = width * step;
  const rgba = new Uint8Array(width * height * 4);
  let above = new Uint8Array(line);
  for (let y = 0; y < height; y++) {
    const how = raw[y * (line + 1)]!;
    const row = new Uint8Array(raw.subarray(y * (line + 1) + 1, (y + 1) * (line + 1)));
    for (let x = 0; x < line; x++) {
      const a = x >= step ? row[x - step]! : 0;
      const b = above[x]!;
      const c = x >= step ? above[x - step]! : 0;
      const p = a + b - c;
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
      row[x]! += how === 1 ? a : how === 2 ? b : how === 3 ? (a + b) >> 1 : how === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) : 0;
    }
    for (let x = 0; x < width; x++) {
      const at = (k: number) => row[x * step + (k * depth) / 8]!;
      const to = (y * width + x) * 4;
      if (kind === 3) rgba.set([palette[at(0) * 3]!, palette[at(0) * 3 + 1]!, palette[at(0) * 3 + 2]!, clear[at(0)] ?? 255], to);
      else if (kind === 0 || kind === 4) rgba.set([at(0), at(0), at(0), kind === 4 ? at(1) : 255], to);
      else rgba.set([at(0), at(1), at(2), kind === 6 ? at(3) : 255], to);
    }
    above = row;
  }
  return { width, height, rgba };
}
