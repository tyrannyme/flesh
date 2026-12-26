import type { Part, Place } from "./glb.ts";
import { COLOR, MATERIAL, MORPH, NORMAL, UV, WEIGHT, type Layer } from "./kernel.ts";
import { back, NOWHERE, placed, times, type Clip, type Matrix, type Skeleton, type Track } from "./rig.ts";
import { Shape, store, type Texture } from "./shape.ts";

/** What a GLB file holds: what `glb` takes to write it again. */
export interface Model {
  name: string;
  parts: Part[];
  skeletons: Skeleton[];
  clips: Clip[];
}

/** A binary glTF file as parts that stand still. Their shapes hold where they are in the model. */
export const read = (file: Uint8Array): Part[] => unpack(file, true).parts;

/** A binary glTF file as parts with places of their own, its skeletons and its clips. */
export const open = (file: Uint8Array): Model => unpack(file, false);

function unpack(file: Uint8Array, still: boolean): Model {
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
    const wide = ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 } as Record<string, number>)[a.type]!;
    const out = a.bufferView === undefined ? new Float64Array(a.count * wide) : plain(a, wide);
    if (a.sparse) {
      const { count, indices, values } = a.sparse;
      const which = plain({ ...indices, count }, 1);
      const what = plain({ ...values, count, componentType: a.componentType, normalized: a.normalized }, wide);
      for (let i = 0; i < count; i++) out.set(what.subarray(i * wide, (i + 1) * wide), which[i]! * wide);
    }
    return out;
  };
  const plain = (a: { bufferView: number; byteOffset?: number; componentType: number; count: number; normalized?: boolean }, wide: number): Float64Array => {
    const { bytes, stride } = view(a.bufferView);
    const from = new DataView(bytes.buffer, bytes.byteOffset + (a.byteOffset ?? 0));
    const kind = a.componentType;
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
  const kept = new Map<string, Texture>();
  const texture = (t: { index: number } | undefined, what: string): { [k: string]: Texture } => {
    if (!t) return {};
    const { source, sampler } = json.textures[t.index];
    const hard = json.samplers?.[sampler]?.magFilter === 9728;
    const key = `${source} ${hard}`;
    if (!kept.has(key)) kept.set(key, { name: json.images[source].name ?? `Image ${source}`, png: view(json.images[source].bufferView).bytes.slice(), hard });
    return { [what]: kept.get(key)! };
  };
  const looks: number[] = (json.materials ?? []).map((m: any) => {
    const pbr = m.pbrMetallicRoughness ?? {};
    const strength = m.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1;
    const base = pbr.baseColorFactor ?? [1, 1, 1, 1];
    return store({
      name: m.name ?? "",
      base: base.slice(0, 3) as [number, number, number],
      rough: pbr.roughnessFactor ?? 1,
      metal: pbr.metallicFactor ?? 1,
      glow: (m.emissiveFactor ?? [0, 0, 0]).map((x: number) => x * strength) as [number, number, number],
      glass: m.alphaMode === "BLEND" ? 1 - base[3] : 0,
      double: m.doubleSided ?? false,
      ...(m.alphaMode === "MASK" ? { cut: true } : {}),
      ...texture(pbr.baseColorTexture, "image"),
      ...texture(m.normalTexture, "bumps"),
      ...texture(pbr.metallicRoughnessTexture, "finish"),
      ...texture(m.emissiveTexture, "shine"),
    });
  });

  // Everywhere a part stands when nothing moves, for the shapes that bones bend.
  const stands: Matrix[] = [];
  const own = (n: any): Place => (n.matrix ? apart(turned(n.matrix)) : { ...(n.translation && { at: n.translation }), ...(n.rotation && { turn: n.rotation }), ...(n.scale && { scale: n.scale }) });
  const matrix = (n: any): Matrix => (n.matrix ? turned(n.matrix) : placed(own(n)));
  const stand = (at: number, above: Matrix): void => {
    stands[at] = times(above, matrix(json.nodes[at]));
    for (const c of json.nodes[at].children ?? []) stand(c, stands[at]!);
  };
  const roots: number[] = json.scenes[json.scene ?? 0].nodes ?? [];
  for (const n of roots) stand(n, NOWHERE);

  const shape = (at: number, skin?: any): Shape => {
    const co: number[] = [];
    const corners: number[] = [];
    const colors: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const mats: number[] = [];
    let bent = true;
    let painted = false;
    let mapped = false;
    const morphs: number = json.meshes[at].primitives[0]?.targets?.length ?? 0;
    const moves: number[] = [];
    const weights: number[] = [];
    // Where each bone takes a point of the shape in the pose the parts stand in.
    const inverse = skin?.inverseBindMatrices === undefined ? undefined : numbers(skin.inverseBindMatrices);
    const pose: Matrix[] = (skin?.joints ?? []).map((j: number, k: number) => {
      const rest = stands[j] ?? NOWHERE;
      return inverse ? times(rest, turned(inverse.subarray(k * 16, k * 16 + 16))) : rest;
    });
    const seen = new Map<string, number>();
    for (const p of json.meshes[at].primitives) {
      if ((p.mode ?? 4) !== 4) continue;
      const pos = numbers(p.attributes.POSITION);
      const nor = p.attributes.NORMAL === undefined ? undefined : numbers(p.attributes.NORMAL);
      const col = p.attributes.COLOR_0 === undefined ? undefined : numbers(p.attributes.COLOR_0);
      const cw = col ? col.length / (pos.length / 3) : 0;
      const uv = p.attributes.TEXCOORD_0 === undefined ? undefined : numbers(p.attributes.TEXCOORD_0);
      const order = p.indices === undefined ? Float64Array.from({ length: pos.length / 3 }, (_, i) => i) : numbers(p.indices);
      const look = looks[p.material ?? -1] ?? 0;
      if (col) painted = true;
      if (uv) mapped = true;
      if (!nor) bent = false;
      const targets: Float64Array[] = Array.from({ length: morphs }, (_, k) => {
        const at = p.targets?.[k]?.POSITION;
        return at === undefined ? new Float64Array(pos.length) : numbers(at);
      });
      const pull = new Float64Array((pos.length / 3) * pose.length);
      if (skin)
        for (let set = 0; p.attributes[`JOINTS_${set}`] !== undefined; set++) {
          const [joints, much] = [numbers(p.attributes[`JOINTS_${set}`]), numbers(p.attributes[`WEIGHTS_${set}`])];
          for (let k = 0; k < joints.length; k++) if (much[k]) pull[(k >> 2) * pose.length + joints[k]!]! += much[k]!;
        }
      // Put every point where its bones hold it, and turn its normal and morphs along.
      if (skin)
        for (let i = 0; i < pos.length / 3; i++) {
          const m = new Array<number>(12).fill(0);
          let all = 0;
          for (let b = 0; b < pose.length; b++) {
            const w = pull[i * pose.length + b]!;
            all += w;
            if (w) for (let k = 0; k < 12; k++) m[k] = m[k]! + pose[b]![k]! * w;
          }
          if (!all) continue;
          const to = (a: Float64Array, one: number) => {
            const [x, y, z] = [a[i * 3]!, a[i * 3 + 1]!, a[i * 3 + 2]!];
            for (let r = 0; r < 3; r++) a[i * 3 + r] = (m[r * 4]! * x + m[r * 4 + 1]! * y + m[r * 4 + 2]! * z + one * m[r * 4 + 3]!) / all;
          };
          to(pos, 1);
          for (const t of targets) to(t, 0);
          const way = nor && back(m);
          if (way) {
            const [x, y, z] = [nor[i * 3]!, nor[i * 3 + 1]!, nor[i * 3 + 2]!];
            const n = [0, 1, 2].map((r) => way[r]! * x + way[4 + r]! * y + way[8 + r]! * z);
            const long = Math.sqrt(n[0]! ** 2 + n[1]! ** 2 + n[2]! ** 2) || 1;
            for (let r = 0; r < 3; r++) nor[i * 3 + r] = n[r]! / long;
          }
        }
      // Vertices were split where normals or colours change. Put them back together by place, unless they move apart.
      const place = Array.from({ length: pos.length / 3 }, (_, i) => {
        const three = (a: Float64Array) => `${a[i * 3]},${a[i * 3 + 1]},${a[i * 3 + 2]}`;
        const key = [three(pos), ...targets.map(three), ...(skin ? [pull.subarray(i * pose.length, (i + 1) * pose.length).join()] : [])].join(";");
        let v = seen.get(key);
        if (v === undefined) {
          seen.set(key, (v = co.length / 3));
          co.push(pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!);
          for (const t of targets) moves.push(t[i * 3]!, t[i * 3 + 1]!, t[i * 3 + 2]!);
          for (let b = 0; b < pose.length; b++) weights.push(pull[i * pose.length + b]!);
        }
        return v;
      });
      for (let t = 0; t + 2 < order.length; t += 3) {
        const three = [order[t]!, order[t + 1]!, order[t + 2]!];
        if (new Set(three.map((i) => place[i]!)).size < 3) continue;
        mats.push(look);
        for (const i of three) {
          corners.push(place[i]!);
          if (nor) normals.push(nor[i * 3]!, nor[i * 3 + 1]!, nor[i * 3 + 2]!);
          uvs.push(uv?.[i * 2] ?? 0, 1 - (uv?.[i * 2 + 1] ?? 0));
          for (let k = 0; k < 3; k++) colors.push(col ? col[i * cw + k]! : 1);
          colors.push(1);
        }
      }
    }
    const layer = (id: number, on: 0 | 1 | 2, width: number, mixes: boolean, data: number[]): Layer => ({ id, on, width, mixes, data: Float64Array.from(data) });
    return new Shape({
      co: Float64Array.from(co),
      starts: Int32Array.from({ length: mats.length + 1 }, (_, i) => i * 3),
      corners: Int32Array.from(corners),
      layers: [...(painted ? [layer(COLOR, 2, 4, true, colors)] : []), ...(mapped ? [layer(UV, 2, 2, true, uvs)] : []), layer(MATERIAL, 1, 1, false, mats), ...(bent ? [layer(NORMAL, 2, 3, true, normals)] : []), ...(skin && !still ? [layer(WEIGHT, 0, pose.length, true, weights)] : []), ...(morphs && !still ? [layer(MORPH, 0, morphs * 3, true, moves)] : [])],
    });
  };

  // Clips and skeletons find parts by name, so those they use need one that no other part has.
  const names: string[] = json.nodes.map((n: any, at: number) => n.name ?? `Part ${at}`);
  if (!still) {
    const taken = new Map<string, number>();
    for (const n of names) taken.set(n, (taken.get(n) ?? 0) + 1);
    const meant = new Set<number>([...(json.skins ?? []).flatMap((s: any) => s.joints), ...(json.animations ?? []).flatMap((a: any) => a.channels.map((c: any) => c.target.node))]);
    for (const at of [...meant].sort((a, b) => a - b)) {
      const name = names[at];
      if (name === undefined || taken.get(name) === 1) continue;
      let k = 2;
      while (taken.has(`${name} ${k}`)) k++;
      taken.set(name, taken.get(name)! - 1);
      taken.set((names[at] = `${name} ${k}`), 1);
    }
  }
  const skeletons: Skeleton[] = (still ? [] : json.skins ?? []).map((s: any, at: number) => ({ name: s.name ?? `Skeleton ${at}`, bones: s.joints.map((j: number) => names[j]) }));

  const node = (at: number): Part => {
    const n = json.nodes[at];
    const skin = json.skins?.[n.skin];
    const made = n.mesh === undefined ? undefined : shape(n.mesh, skin);
    const parts: Part[] = (n.children ?? []).map(node);
    if (still) return { name: names[at]!, ...(made && { shape: skin ? made : made.matrix(stands[at]!) }), parts };
    const targets: string[] = Array.from({ length: json.meshes?.[n.mesh]?.primitives[0]?.targets?.length ?? 0 }, (_, k) => json.meshes[n.mesh].extras?.targetNames?.[k] ?? `Morph ${k}`);
    return { name: names[at]!, ...(made && { shape: made }), parts, ...(skin ? { skeleton: skeletons[n.skin]!.name } : { place: own(n) }), ...(targets.length ? { morphs: targets } : {}) };
  };

  const WHAT = { translation: "at", rotation: "turn", scale: "scale", weights: "morphs" } as const;
  const clips = (still ? [] : json.animations ?? []).map((a: any, at: number): Clip => {
    const name = a.name ?? `Clip ${at}`;
    const tracks = a.channels.filter((c: any) => c.target.node !== undefined).map(({ sampler, target }: any): Track => {
      const { input, output, interpolation } = a.samplers[sampler];
      if (interpolation === "CUBICSPLINE") throw new Error(`Clip "${name}" moves "${names[target.node]}" along curves, which can't be read. Export it with straight keys.`);
      return { part: names[target.node]!, what: WHAT[target.path as keyof typeof WHAT], times: numbers(input), values: numbers(output), ...(interpolation === "STEP" ? { hold: true } : {}) };
    });
    return { name, ...(a.extras?.loop === undefined ? {} : { loop: Boolean(a.extras.loop) }), tracks };
  });
  return { name: json.scenes[json.scene ?? 0].name ?? "", parts: roots.map(node), skeletons, clips };
}

/** Four columns of four, as files have them. */
const turned = (m: ArrayLike<number>): Matrix => [0, 1, 2].flatMap((r) => [m[r]!, m[4 + r]!, m[8 + r]!, m[12 + r]!]);

/** A matrix as a place, a turn and a scale. */
function apart(m: Matrix): Place {
  const scale = [0, 1, 2].map((c) => Math.sqrt(m[c]! ** 2 + m[4 + c]! ** 2 + m[8 + c]! ** 2)) as [number, number, number];
  const [a, b, c, d, e, f, g, h, i] = [0, 1, 2].flatMap((r) => [0, 1, 2].map((k) => m[r * 4 + k]! / (scale[k] || 1))) as [number, number, number, number, number, number, number, number, number];
  // Inside out: turn the first axis round.
  const way = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g) < 0 ? -1 : 1;
  scale[0] *= way;
  const [p, q, s] = [a * way, d * way, g * way];
  const four = [1 + p - e - i, 1 - p + e - i, 1 - p - e + i, 1 + p + e + i];
  const k = four.indexOf(Math.max(...four));
  const turn = [[four[0]!, b + q, c + s, h - f], [b + q, four[1]!, f + h, c - s], [c + s, f + h, four[2]!, q - b], [h - f, c - s, q - b, four[3]!]][k]!;
  const long = Math.sqrt(turn.reduce((n, x) => n + x * x, 0));
  return { at: [m[3]!, m[7]!, m[11]!], turn: turn.map((x) => x / long) as unknown as NonNullable<Place["turn"]>, scale };
}
