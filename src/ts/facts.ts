import { call, COLOR, MATERIAL, maths, type Mesh, OBJECT, op, UV } from "./kernel.ts";
import { pixelsOf, unpng } from "./png.ts";
import { surfaces } from "./read.ts";

type Three = [number, number, number];

/** What CatKit's automatic checks judge, in the form it stores: metres, with Z up. */
export interface Facts {
  objects: { name: string; triangles: number; degenerate: number; degenerateAt?: Three; area: number; min: Three; max: Three }[];
  materials: string[];
  /** Connected pieces of all objects. */
  parts: number;
  empties?: string[];
  bounds?: { min: Three; max: Three };
  /** Pieces closer than this touch. */
  touch?: number;
  /** Two objects closer than a tenth of the model's radius. */
  pairs?: { parts: [string, string]; distance: number; crossing: boolean; size: number; at?: Three }[];
  /** Pieces that neither stand on the ground nor touch what does. */
  floating?: {
    parts: string[];
    partCount: number;
    /** Set when other pieces of the same objects are elsewhere. */
    loose?: { pieces: number; centre: Three; material?: string };
    gap: number | null;
    nearest?: string;
    at: Three;
    above: number;
    size: number;
  }[];
  /** Faces of two pieces that lie in one plane, look the same way and show. */
  overlaps?: { parts: [string, string]; samples: number; places: Overlap[]; placeCount: number; sameColor?: true }[];
  gaps?: { parts: [string, string]; width: number; at: Three }[];
  inverted?: { name: string; faces: number; inverted: number; at: Three; size: number; doubleSided: boolean; open?: true }[];
  nonManifold?: { name: string; edges: number; at: Three; diagonal?: number }[];
  grid: { faces: number; aligned: number; sloped?: { part: string; at: Three }; offsets?: (number[] | null)[] };
  cutouts?: Cutout[];
  ms: number;
}

interface Overlap { samples: number; at: Three; size: number; faces: [string, number][]; angle: number; distance: number }

/** A material that cuts out or blends, and how much of its picture that leaves. */
interface Cutout { name: string; alphaMode: "MASK" | "BLEND"; doubleSided: boolean; cutoff: number; hidden?: number; shown?: number; hard?: number; untextured?: true }

/** To some decimals, and to the even one where a number lies halfway, as Python rounds. */
export function round(x: number, digits: number): number {
  const steps = Math.abs(x) * 10 ** digits;
  const off = steps - Math.floor(steps);
  // Far from halfway any way of rounding is the right one.
  if (steps < 1e9 && Math.abs(off - 0.5) > 1e-6) return x < 0 && steps > 0.5 ? -Math.round(steps) / 10 ** digits : Math.round(steps) / 10 ** digits;
  const long = Math.abs(x).toFixed(digits + 25);
  const down = Number(long.slice(0, digits ? -25 : -26));
  const rest = long.slice(-25);
  const half = `5${"0".repeat(24)}`;
  const up = rest > half || (rest === half && Number(long.at(-26)) % 2 === 1);
  const all = up ? Number((down + 10 ** -digits).toFixed(digits)) : down;
  return x < 0 && all ? -all : all;
}

/** In the order Python sorts names. */
const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Measures a finished GLB, anyone's. */
export function facts(file: Uint8Array): Facts {
  const began = performance.now();
  const { objects, empties, json, bytes } = surfaces(file);
  const taken = new Set<string>();
  const made: any[] = json.materials ?? [];
  const names = made.map((m, k) => {
    const name: string = m.name ?? `Material_${k}`;
    let one = name;
    for (let n = 1; taken.has(one); n++) one = `${name}.${String(n).padStart(3, "0")}`;
    taken.add(one);
    return one;
  });

  // Triangles without a material get one of their own, at the end.
  const pictures: number[] = [];
  const looks = [...made, {}].flatMap((m, k) => {
    const source = json.textures?.[m.pbrMetallicRoughness?.baseColorTexture?.index]?.source;
    if (source !== undefined && !pictures.includes(source)) pictures.push(source);
    return [(m.doubleSided ? 1 : 0) + ((names[k] ?? "").startsWith("CatKit cards") ? 2 : 0), source === undefined ? -1 : pictures.indexOf(source)];
  });
  const drawn = pictures.flatMap((source) => {
    const { bufferView, mimeType } = json.images[source];
    // Only PNG can be read. The kernel knows that the others are there, but not what is on them.
    if (bufferView === undefined || mimeType !== "image/png") return [Int32Array.of(0, 0, 3)];
    const { width, height, each, data } = pixelsOf(bytes(bufferView));
    const whole = new Uint8Array(Math.ceil(data.length / 4) * 4);
    whole.set(data);
    return [Int32Array.of(width, height, each), new Int32Array(whole.buffer)];
  });
  const head = [objects.length, ...objects.map((o) => o.co.length / 3), made.length + 1, ...looks, pictures.length];
  const ints = new Int32Array(drawn.reduce((n, d) => n + d.length, head.length));
  ints.set(head);
  drawn.reduce((at, d) => (ints.set(d, at), at + d.length), head.length);

  const count = (of: (o: (typeof objects)[number]) => number) => objects.reduce((n, o) => n + of(o), 0);
  const triangles = count((o) => o.looks.length);
  const mesh: Mesh = {
    co: new Float64Array(count((o) => o.co.length)),
    starts: Int32Array.from({ length: triangles + 1 }, (_, k) => k * 3),
    corners: new Int32Array(triangles * 3),
    layers: [
      { id: OBJECT, on: 1, width: 1, mixes: false, data: new Float64Array(triangles) },
      { id: MATERIAL, on: 1, width: 1, mixes: false, data: new Float64Array(triangles) },
      { id: UV, on: 2, width: 2, mixes: true, data: new Float64Array(triangles * 6) },
    ],
  };
  if (objects.some((o) => o.colors)) {
    const data = new Float64Array(triangles * 12).fill(1);
    const known = new Map<number, number>();
    const pow = maths("pow");
    // Colours are compared the way pictures store them.
    const stored = (x: number) => known.get(x) ?? known.set(x, x <= 0.0031308 ? x * 12.92 : 1.055 * pow(x, 1 / 2.4) - 0.055).get(x)!;
    let to = 0;
    for (const o of objects) {
      if (o.colors) o.colors.forEach((x, k) => (data[to + k] = k % 4 < 3 ? stored(x) : x));
      else for (let k = 3; k < o.looks.length * 12; k += 4) data[to + k] = 0;
      to += o.looks.length * 12;
    }
    mesh.layers.push({ id: COLOR, on: 2, width: 4, mixes: true, data });
  }
  let [at, point] = [0, 0];
  for (const [k, o] of objects.entries()) {
    mesh.co.set(o.co, point * 3);
    mesh.corners.set(o.corners.map((c) => c + point), at * 3);
    mesh.layers[0]!.data.fill(k, at, at + o.looks.length);
    mesh.layers[1]!.data.set(o.looks.map((l) => (l < 0 ? made.length : l)), at);
    mesh.layers[2]!.data.set(o.uvs, at * 6);
    at += o.looks.length;
    point += o.co.length / 3;
  }
  const r = call(op.facts, [], ints, [mesh]);

  const list = <T>(one: () => T): T[] => Array.from({ length: r.int() }, one);
  const turned = (): Three => {
    const [x, y, z] = [r.num(), r.num(), r.num()];
    return [x, -z, y];
  };
  const spot = (digits = 4): Three => turned().map((x) => round(x, digits)) as Three;
  // The lowest and the highest corner change places on the axis that turns round.
  const box = (): { min: Three; max: Three } => {
    const [a, b] = [spot(5), spot(5)];
    return { min: [a[0], b[1], a[2]], max: [b[0], a[1], b[2]] };
  };
  const name = () => objects[r.int()]!.name;
  const two = (): [string, string] => [name(), name()].sort(byName) as [string, string];

  const measured = objects.map((o) => {
    const [all, flat] = [r.int(), r.int()];
    const area = round(r.num(), 6);
    const where = spot();
    return { name: o.name, triangles: all, degenerate: flat, ...(flat ? { degenerateAt: where } : {}), area, ...box() };
  });
  const [faces, aligned, sloped, off] = [r.int(), r.int(), r.int(), r.int()];
  const slopedAt = spot();
  const on = [0, 1, 2].map(() => {
    const n = r.int();
    return n < 0 ? null : Array.from({ length: n }, r.num);
  });
  // From the lowest corner up. What is Z here goes the other way as Y there.
  const from = (values: number[] | null, back = false) => {
    if (!values) return null;
    const [low, high] = [values[0]!, values.at(-1)!];
    return back ? values.map((v) => round(high - v, 5)).reverse() : values.map((v) => round(v - low, 5));
  };
  const grid: Facts["grid"] = {
    faces,
    aligned,
    ...(aligned < faces ? { sloped: { part: objects[sloped]!.name, at: slopedAt } } : {}),
    ...(off || !objects.length ? {} : { offsets: [from(on[0]!), from(on[2]!, true), from(on[1]!)] }),
  };
  const used = new Set(objects.flatMap((o) => [...new Set(o.looks)]).filter((l) => l >= 0));
  const materials = [...used].map((k) => names[k]!).sort(byName);
  const cut = cutouts(json, bytes);
  const rest = () => ({ ...(cut.length ? { cutouts: cut } : {}), ms: Math.round(performance.now() - began) });
  const parts = r.int();
  if (!parts) return { objects: measured, materials, parts, grid, ...rest() };

  const radius = r.num();
  const bounds = box();
  const pairs = new Map<string, NonNullable<Facts["pairs"]>[number]>();
  list(() => {
    const [names, how] = [two(), r.int()];
    const [far, size] = [r.num(), round(r.num(), 4)];
    const place = spot();
    const key = names.join("\n");
    const known = pairs.get(key) ?? { parts: names, distance: Infinity, crossing: false, size: 0 };
    pairs.set(key, known);
    if (how === 2 && !known.crossing) known.crossing = true;
    else if (far >= known.distance) return;
    known.distance = Math.min(known.distance, far);
    known.size = size;
    if (how) known.at = place;
  });
  const floating = list(() => {
    const pieces = r.int();
    const all = [...new Set(Array.from({ length: pieces }, name))].sort(byName);
    const [others, material, near] = [r.int(), r.int(), r.int()];
    const gap = r.num();
    const place = spot();
    const [above, size] = [round(r.num(), 4), round(r.num(), 4)];
    const centre = spot();
    return {
      parts: all.slice(0, 6), partCount: all.length,
      ...(others ? { loose: { pieces, centre, ...(material < 0 ? {} : { material: names[material] ?? "" }) } } : {}),
      gap: near < 0 ? null : round(gap, 4), ...(near < 0 ? {} : { nearest: objects[near]!.name }), at: place, above, size,
    };
  });
  const overlaps = new Map<string, { parts: [string, string]; same: boolean; places: Overlap[] }>();
  list(() => {
    const [a, b] = [name(), name()];
    const pair = [[a, r.int()], [b, r.int()]] as [string, number][];
    const [samples, same] = [r.int(), r.int() === 1];
    const place = spot();
    const [size, angle, distance] = [round(r.num(), 4), round(r.num(), 2), round(r.num(), 6)];
    const names = [a, b].sort(byName) as [string, string];
    const key = [...names, same].join("\n");
    const known = overlaps.get(key) ?? { parts: names, same, places: [] };
    overlaps.set(key, known);
    known.places.push({ samples, at: place, size, faces: pair.sort((p, q) => byName(p[0], q[0]) || p[1] - q[1]), angle, distance });
  });
  const gaps = new Map<string, NonNullable<Facts["gaps"]>[number]>();
  list(() => {
    const names = two();
    const width = r.num();
    const place = spot();
    const known = gaps.get(names.join("\n"));
    if (width > (known?.width ?? 0)) gaps.set(names.join("\n"), { parts: names, width, at: place });
  });
  const crowded = new Map<string, NonNullable<Facts["nonManifold"]>[number]>();
  list(() => {
    const [of, edges, solid] = [name(), r.int(), r.int()];
    const place = spot();
    const known = crowded.get(of) ?? { name: of, edges: 0, at: place };
    crowded.set(of, known);
    known.edges += edges;
    if (solid) known.diagonal = (known.diagonal ?? 0) + solid;
  });
  const inverted = new Map<string, NonNullable<Facts["inverted"]>[number]>();
  list(() => {
    const [of, all, wrong, closed, both] = [name(), r.int(), r.int(), r.int() === 1, r.int() === 1];
    const place = spot();
    const size = round(r.num(), 4);
    const key = [of, closed, both, all === wrong].join("\n");
    const known = inverted.get(key) ?? { name: of, faces: 0, inverted: 0, at: place, size, doubleSided: both, ...(closed ? {} : { open: true as const }) };
    inverted.set(key, known);
    known.faces += all;
    known.inverted += wrong;
  });
  return {
    objects: measured, materials, parts, empties: [...empties].sort(byName), bounds, touch: round(radius * 0.01, 6),
    pairs: [...pairs.values()].map((p) => ({ ...p, distance: round(p.distance, 5) })),
    floating,
    overlaps: [...overlaps.values()].map(({ parts: of, same, places }) => ({
      parts: of, samples: places.reduce((n, p) => n + p.samples, 0), places: [...places].sort((a, b) => b.samples - a.samples).slice(0, 6), placeCount: places.length, ...(same ? { sameColor: true as const } : {}),
    })),
    gaps: [...gaps.values()].map((g) => ({ ...g, width: round(g.width, 4) })),
    inverted: [...inverted.values()], nonManifold: [...crowded.values()], grid, ...rest(),
  };
}

/** Every material that cuts out or blends, with the shares of its picture that its alpha hides and shows. */
function cutouts(json: any, bytes: (view: number) => Uint8Array): Cutout[] {
  return (json.materials ?? []).flatMap((m: any, k: number): Cutout[] => {
    if (m.alphaMode !== "MASK" && m.alphaMode !== "BLEND") return [];
    const cutoff: number = m.alphaCutoff ?? 0.5;
    const alpha: number = m.pbrMetallicRoughness?.baseColorFactor?.[3] ?? 1;
    const one: Cutout = { name: m.name ?? `material ${k}`, alphaMode: m.alphaMode, doubleSided: m.doubleSided === true, cutoff };
    const image = json.images?.[json.textures?.[m.pbrMetallicRoughness?.baseColorTexture?.index]?.source];
    const all = { hidden: alpha >= cutoff ? 0 : 1, shown: alpha >= cutoff ? 1 : 0 };
    if (!image) return [{ ...one, untextured: true, ...all }];
    if (image.bufferView === undefined) return [one];
    // A JPEG has no alpha.
    if (image.mimeType === "image/jpeg") return [{ ...one, ...all, hard: 1 }];
    if (image.mimeType !== "image/png") return [one];
    const { rgba } = unpng(bytes(image.bufferView));
    let [hidden, hard] = [0, 0];
    for (let at = 3; at < rgba.length; at += 4) {
      const a = (rgba[at]! / 255) * alpha;
      if (a < cutoff) hidden++;
      if (a <= 0.1 || a >= 0.9) hard++;
    }
    const texels = rgba.length / 4;
    return [{ ...one, hidden: hidden / texels, shown: 1 - hidden / texels, hard: hard / texels }];
  });
}
