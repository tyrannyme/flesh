import { joinGrids, placeGrids } from "./vox.ts";
import { triangulated } from "./triangles.ts";
import type { Parts } from "./finish.ts";
import { opaque, pixelsOf, png, thin, unpng, type Pixels } from "./png.ts";
import { Socket } from "./socket.ts";
import { call, COLOR, CREASE, MATERIAL, maths, MORPH, NORMAL, op, SHARP, UV, withBytes, type Layer, type Mesh, type Reply } from "./kernel.ts";

export type Point = readonly [x: number, y: number, z: number];
export type Flat = readonly [x: number, y: number];
/** `"#rrggbb"` or `"#rgb"`, as on a screen, or what `mix` makes. */
export type Color = string | Mixed;
/** Amounts of red, green and blue light. */
export type Mixed = readonly [r: number, g: number, b: number];

/** What a surface is like at the place being painted. */
export interface Here {
  /** The colour there now. */
  color: Mixed;
  /** The way the surface faces: `[0, 1, 0]` is straight up. */
  normal: Point;
  /** 0 where it is flat, up to 1 on a sharp edge, where paint wears off. */
  edge: number;
  /** 0 where it is flat, up to 1 in a tight corner or where two parts meet, where dirt stays. */
  hollow: number;
  /** 1 in the open, down to 0 deep inside or under something: soft shade, and where weather doesn't come. */
  open: number;
  /** The long way of the piece it is on, for grain, folds and brush strokes that run along a beam or a sleeve. Straight up where no way is longer. */
  along: Point;
  rough: number;
  metal: number;
  /** What the surface is made of: `here.material.name`. */
  material: Material;
}
/** What to put there: a colour, or more of what makes a surface. What is left out stays. `bump` raises it by that many metres, or
 * presses it in below 0: it is felt by light only, and adds to the bumps already there. */
export type Ink = Color | { color?: Color; rough?: number; metal?: number; glow?: Color; bump?: number } | undefined | void;

const sin = maths("sin");
const cos = maths("cos");
const pow = maths("pow");
const RAD = Math.PI / 180;

/** A picture on a surface, as the bytes of a PNG. */
export interface Texture {
  name: string;
  png: Uint8Array;
  /** Shows its pixels as squares instead of blending them. */
  hard?: boolean;
  /** Wrap modes along U and V as numbered by glTF. */
  wrap?: readonly [number, number];
}

/** What `finish` knows how to make, in the order the kernel counts them. */
const KINDS = ["wood", "leather", "cloth", "stone", "glaze", "skin", "bark", "leaf"] as const;
export type Kind = (typeof KINDS)[number];
/** Other looks of wood than carved, in the same order after the kinds. */
const WOODS = ["brushed", "plain", "weathered"] as const;
export type Wood = "carved" | (typeof WOODS)[number];

/** What a surface is made of. */
export interface Material {
  name: string;
  /** The light it sends back, times the colours painted on the shape. */
  base: readonly [r: number, g: number, b: number];
  rough: number;
  metal: number;
  /** The colour it gives off, and how strongly. */
  glow: readonly [r: number, g: number, b: number];
  /** How much light goes through it, 0 to 1. */
  glass: number;
  /** What it is, for `finish` to give it grain. */
  kind?: Kind;
  /** Which wood it looks like, if it is wood and not carved. */
  wood?: (typeof WOODS)[number];
  /** Drawn from both sides, for leaves and cloth without thickness. */
  double: boolean;
  /** The colours, times `base`. Clear pixels are cut out where `cut` is set. */
  image?: Texture;
  cut?: boolean;
  /** The threshold and tint alpha of a masked glTF material. */
  cutoff?: number;
  alpha?: number;
  /** Glass by the clear pixels of its picture, as some finished files have it. */
  pane?: boolean;
  /** UV set numbers for the finish, normal map and glow, where they differ. */
  separate?: readonly [finish: number, bumps: number, shine: number];
  /** Where light comes off differently: a normal map, a map of roughness (green) and metal (blue), and one of the glow. */
  bumps?: Texture;
  /** Scale of the normal map's two tangent components. */
  bumpScale?: number;
  /** In red it may say how open a place is, which `shaded` turns on. */
  finish?: Texture;
  shaded?: boolean;
  shine?: Texture;
  /** Shows its colour as it is, whatever light falls on it. */
  unlit?: boolean;
  /** Set on the second skin that shows as the line around a shape, and is no part of its form. */
  line?: boolean;
}
/** Which way the light comes from in pictures without a floor, and where lines are thin. */
export const SUN: Point = [0.371, 0.743, 0.557];
/** Not quite black, a little blue. */
export const INKY = "#12131a";
/** The bumps of the normal maps painted here, in metres, so that a later picture can take them over. */
const heights = new WeakMap<Texture, { size: number; high: Float32Array }>();
/** Every pixel of the pictures painted here, of which a file holds less: painting again starts from these. */
const painted = new WeakMap<Texture, { size: number; rgb: Uint8Array }>();
/** A picture painted here. Its file is made when somebody wants it: most are painted over before that. */
function picture(name: string, size: number, what: 0 | 1 | 2, done: Uint8Array, rgb: Uint8Array, hard: boolean): Texture {
  let file: Uint8Array | undefined;
  const made: Texture = {
    name,
    // Squares that show are few colours already, and each of them is meant.
    get png() {
      return (file ??= hard ? png({ width: size, height: size, rgb }) : thin(size, what, done, rgb));
    },
    ...(hard ? { hard } : {}),
  };
  painted.set(made, { size, rgb });
  return made;
}
const everyPixel = (t: Texture): Pixels => {
  const { size, rgb } = painted.get(t) ?? {};
  return rgb ? { width: size!, height: size!, rgba: opaque(rgb) } : unpng(t.png);
};
export const materials: Material[] = [];
const known = new Map<string, number>();
const textures = new Map<Texture, number>();
export function store(m: Material): number {
  // Whatever order it was put together in.
  const key = JSON.stringify(Object.entries(m).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)), (_, v) => {
    if (!v || !(painted.has(v) || v.png instanceof Uint8Array)) return v;
    if (!textures.has(v)) textures.set(v, textures.size);
    return textures.get(v);
  });
  let at = known.get(key);
  if (at === undefined) known.set(key, (at = materials.push(m) - 1));
  return at;
}
/** Shapes start as this: grey, with no name of its own. */
const PLAIN: Material = { name: "", base: [0.6, 0.6, 0.6], rough: 0.6, metal: 0, glow: [0, 0, 0], glass: 0, double: false };
store(PLAIN);
/** Back to how it was at the start, for a program that makes one model after another: the order of materials in a GLB follows
 * this list, so what an earlier model stored would show in the next. Shapes made before are no longer of use. */
export function forget(): void {
  materials.length = 0;
  known.clear();
  textures.clear();
  store(PLAIN);
}

/** A material with a name, which is how a game finds it again: to recolour it, or to make it move like water.
 * `const gold = material("gold", "#fdb679", { rough: 0.3 })`, then `ball(1).of(gold)`. */
export function material(
  name: string,
  color: Color = "#ffffff",
  { rough = 0.6, metal = 0, glow, strength = 1, ...more }: { rough?: number; metal?: number; glow?: Color; strength?: number } & Partial<Pick<Material, "glass" | "double" | "image" | "cut" | "bumps" | "finish" | "shine" | "kind" | "unlit">> = {},
): Material {
  if (!name) throw new Error("material: give it a name. For a colour without one, use .color().");
  const [r, g, b] = linear(color);
  const [gr, gg, gb] = glow ? linear(glow) : [0, 0, 0];
  need("material", "strength", strength, 0);
  share("material", "glass", more.glass ?? 0);
  return { name, base: [r, g, b], rough: share("material", "rough", rough), metal: share("material", "metal", metal), glow: [gr * strength, gg * strength, gb * strength], glass: 0, double: false, ...more };
}

const WHITE = [1, 1, 1, 1] as const;
const light = new Map<string, readonly [number, number, number, number]>();
export function linear(color: Color): readonly [number, number, number, number] {
  if (typeof color !== "string") {
    if (Array.isArray(color) && color.length === 3 && Number.isFinite(color[0]) && Number.isFinite(color[1]) && Number.isFinite(color[2])) return [color[0], color[1], color[2], 1];
    if (!Array.isArray(color) || color.length < 3 || !color.every(Number.isFinite)) throw new Error(`${JSON.stringify(color)} is not a colour. Write it as "#rrggbb", or use mix(a, b, 0.5).`);
    return [color[0], color[1], color[2], 1];
  }
  let found = light.get(color);
  if (found) return found;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color)?.[1];
  if (!hex) throw new Error(`${JSON.stringify(color)} is not a colour. Write it as "#rrggbb".`);
  const at = (k: number) => {
    const v = parseInt(hex.length === 3 ? hex[k]! + hex[k]! : hex.slice(k * 2, k * 2 + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4);
  };
  light.set(color, (found = [at(0), at(1), at(2), 1]));
  return found;
}

function need(call: string, name: string, x: number, least = -Infinity): number {
  if (Array.isArray(x)) throw new Error(`${call}: ${name} is a list. Write the numbers one by one: .${call}(${x.join(", ")}).`);
  if (typeof x !== "number" || !Number.isFinite(x)) throw new Error(`${call}: ${name} is ${x}. It must be a number.`);
  if (x < least) throw new Error(`${call}: ${name} is ${x}. It must be ${least === 0 ? "0 or more" : `at least ${least}`}.`);
  return x;
}
/** A share of something. */
function share(call: string, name: string, x: number): number {
  if (need(call, name, x, 0) > 1) throw new Error(`${call}: ${name} is ${x}. It must be from 0 to 1.`);
  return x;
}
/** How many of something, to the nearest whole one. */
function count(call: string, name: string, x: number, least: number): number {
  const n = Math.round(need(call, name, x, least));
  if (n > 4096) throw new Error(`${call}: ${name} is ${x}. More than 4096 can't be seen. 24 is round enough for most things, and 64 for a large one.`);
  return n;
}

function sized(size: number): void {
  if (![16, 32, 64, 128, 256, 512, 1024, 2048].includes(size)) throw new Error(`paint: a picture of ${size} pixels doesn't work everywhere. Use 256, 512, 1024 or 2048.`);
}

/** Every piece of the surface needs pixels of its own, or it would show the colours of another. */
function crowded(what: string, pieces: number, size: number): Error {
  const enough = [32, 64, 128, 256, 512, 1024, 2048].find((s) => s > size && s * s >= pieces * 30);
  const instead = enough ? `Write size: ${enough}.` : "Give it fewer faces with .simplify(), or do one part at a time.";
  return new Error(`${what}: the surface falls into ${pieces.toLocaleString("en")} flat pieces, more than a picture of ${size} pixels can hold. ${instead}`);
}

function flatten<T extends Float64Array | Int32Array>(Kind: new (n: number) => T, parts: ArrayLike<number>[]): T {
  const all = new Kind(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => (all.set(p, at), at + p.length), 0);
  return all;
}

// A bone or a morph that a shape names travels as a layer of its own on its points, so it survives whatever is done to the shape,
// and shapes that name different ones can be joined.
/** A `chain` is several bones, by name with a line for each, that share the points between them. */
type Carried = "bone" | "chain" | "morph" | "eye" | "hand" | "outline";
const named: { kind: Carried; name: string }[] = [];
const FIRST = 1000;
/** The bones or the morph that a layer is about, if it is about any. */
export const carried = (id: number) => named[id - FIRST];
/** Whether a layer says which bones hold its points. */
const held = (l: Layer) => ["bone", "chain"].includes(carried(l.id)?.kind ?? "");
/** Marks the back and the front of an eye, by the numbers of their points, so that `look` in a clip can aim it. */
export function marked(shape: Shape, back: number, front: number): Shape {
  const data = new Float64Array(shape.mesh.co.length / 3);
  data[back] = 1, data[front] = 2;
  return new Shape({ ...shape.mesh, layers: [...shape.mesh.layers, { id: layerOf("eye", ""), on: 0, width: 1, mixes: true, data }] }, shape.origin);
}
/** Marks a hand: each of its points knows how far it is to some places, such as the wrist. So these go wherever the points go. */
export function handed(shape: Shape, places: { [name: string]: Point }): Shape {
  const { co } = shape.mesh;
  const layers = Object.entries(places).map(([name, to]): Layer => ({ id: layerOf("hand", name), on: 0, width: 3, mixes: true, data: co.map((x, i) => to[i % 3]! - x) }));
  layers.push({ id: layerOf("hand", ""), on: 0, width: 1, mixes: true, data: new Float64Array(co.length / 3).fill(1) });
  return new Shape({ ...shape.mesh, layers: [...shape.mesh.layers.filter((l) => carried(l.id)?.kind !== "hand"), ...layers] }, shape.origin);
}
/** Marks the hands of a whole body: the points that each of these bones holds for the most part. */
export function gripped(shape: Shape, hands: { bone: string; [place: string]: Point | string }[]): Shape {
  const { co, layers } = shape.mesh;
  const own = new Float64Array(co.length / 3);
  const places = new Map<string, Float64Array>();
  for (const { bone, ...to } of hands) {
    const much = layers.find((l) => carried(l.id)?.kind === "bone" && carried(l.id)!.name === bone)?.data;
    for (const [name, at] of Object.entries(to)) {
      if (!places.has(name)) places.set(name, new Float64Array(co.length));
      for (let v = 0; much && v < own.length; v++) if (much[v]! > 0.5) for (let a = 0; a < 3; a++) (own[v] = 1), (places.get(name)![v * 3 + a] = (at as Point)[a]! - co[v * 3 + a]!);
    }
  }
  const made = [["", own, 1] as const, ...[...places].map(([name, data]) => [name, data, 3] as const)].map(([name, data, width]): Layer => ({ id: layerOf("hand", name), on: 0, width, mixes: true, data }));
  return new Shape({ ...shape.mesh, layers: [...layers, ...made] }, shape.origin);
}
/** Whether a layer says for each point how far it is to another place. */
const leads = (l: Layer) => l.width === 3 && ["morph", "hand"].includes(carried(l.id)?.kind ?? "");
export function layerOf(kind: Carried, name: string): number {
  const at = named.findIndex((n) => n.kind === kind && n.name === name);
  return FIRST + (at >= 0 ? at : named.push({ kind, name }) - 1);
}

/** How much wear, in a picture of which size, and how large the model is and where it stands. */
interface Use { amount: number; size?: number; larger?: boolean; seed: number; big: number; low: number; tall: number; cards?: Shape;
  /** How open each pixel gets in some pose, where that is more than as it was made. */
  opened?: Uint8Array }
/** What each finish was put on, to do it again when it is known how the model moves. */
const again = new WeakMap<Texture, { shape: Shape; use: Use; had: Float64Array }>();
/** What `finish` does to all parts at once. Scripts say `finish`. */
export let aged: (shape: Shape, use: Use) => Shape;
/** The flat colours and the one darker tone of a drawing for all parts at once. Scripts say `comic`. */
export let dull: (shape: Shape) => Shape;
export let drawn: (shape: Shape, how: { size: number; light: Point; shade: Color; reach: number; lift: number }) => Shape;
/** The same material in its own colour, whatever light falls on it. */
export let unlit: (shape: Shape) => Shape;
/** Cards with the shade of where they hang, among each other and the rest of the model. `finish` asks for it. */
export let crowned: (cards: Shape, rest?: Shape) => Shape;
const CARDS = "Flesh cards";
/** The older prefix is part of the file format. Keep the material name as read. */
export const isCardName = (name: string): boolean => name.startsWith(CARDS) || name.startsWith("CatKit cards");
/** Whether a material shows a picture with gaps on a sheet. Such a picture stays as it is, and is shared by all that has it. */
export const cutOut = (m: Material): boolean => Boolean(m.cut && m.image);
/** The gaps in the pictures of some cards, for the kernel. */
function cutters(cards: Shape): Int32Array {
  const used = [...new Set(cards.mesh.layers.find((l) => l.id === MATERIAL)!.data)];
  return flatten(Int32Array, [[used.length], ...used.map((k) => {
    const { image } = materials[k]!;
    const { width, height, each, data } = pixelsOf(image!.png);
    const solid = new Uint8Array(Math.ceil((width * height) / 4) * 4).fill(255);
    if (each === 4) for (let p = 0; p < width * height; p++) solid[p] = data[p * 4 + 3]!;
    return flatten(Int32Array, [[width, height, k, image!.hard ? 1 : 0], new Int32Array(solid.buffer)]);
  })]);
}

/** What a boolean says of a shape that has no inside, or that can't be cut. */
const OPEN = 1;
const NOT_A_PLACE = 3;
/** On faces that a round edge is made of, which lean on the faces beside them. */
const SOFT = 7;
// WEIGHTED in call.blood sets one normal per corner, by area and optionally by angle.
const WEIGHTED = 41;

const alike = (a: ArrayLike<number>, b: ArrayLike<number>): boolean => a.length === b.length && Array.prototype.every.call(a, (x: number, k: number) => x === b[k]);

/** A solid or a surface. Every method gives a new shape and leaves this one as it was. Metres, Y up, front to +Z. */
export class Shape {
  #bounds: { low: Point; high: Point } | undefined;
  readonly mesh: Mesh;
  /** The place it turns around once it is in a game. It starts in the middle and goes where the shape goes. */
  readonly origin: Point;
  constructor(mesh: Mesh, origin: Point = [0, 0, 0]) {
    this.mesh = mesh;
    this.origin = origin;
  }

  // Where it is

  get bounds(): { low: Point; high: Point } {
    if (this.#bounds) return this.#bounds;
    const low: [number, number, number] = [Infinity, Infinity, Infinity];
    const high: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    const { co } = this.mesh;
    for (let i = 0; i < co.length; i++) {
      const a = i % 3;
      if (co[i]! < low[a]!) low[a] = co[i]!;
      if (co[i]! > high[a]!) high[a] = co[i]!;
    }
    return (this.#bounds = { low, high });
  }
  get size(): Point {
    const { low, high } = this.bounds;
    return [high[0] - low[0], high[1] - low[1], high[2] - low[2]];
  }
  get middle(): Point {
    const { low, high } = this.bounds;
    return [(high[0] + low[0]) / 2, (high[1] + low[1]) / 2, (high[2] + low[2]) / 2];
  }

  // Join by position for discovery only. A UV seam may need two vertices at exactly the same place.
  #groups(): number[][] {
    const roots = call(op.faceGroups, [], [], [{ ...this.mesh, layers: [] }]).i;
    const groups = new Map<number, number[]>();
    for (const [f, root] of roots.entries()) {
      const group = groups.get(root);
      if (group) group.push(f);
      else groups.set(root, [f]);
    }
    return [...groups.values()];
  }

  /** Loose pieces in order of first face. Give a piece a name by exporting it under that name. */
  pieces(): { number: number; size: Point; center: Point; faces: number; shape: Shape }[] {
    return this.#groups().map((group, i) => {
      const shape = new Shape(selectedFaces(this.mesh, group), this.origin);
      return { number: i + 1, size: shape.size, center: shape.middle, faces: group.length, shape };
    });
  }

  #piece(name: string, number: number, change?: Shape | null): Shape {
    const groups = this.#groups();
    if (!Number.isInteger(number) || number < 1 || number > groups.length)
      throw new Error(`${name}: piece ${number} is out of range. Choose a number from 1 to ${groups.length} in .pieces().`);
    if (change === undefined) return new Shape(selectedFaces(this.mesh, groups[number - 1]!), this.origin);
    if (!change && groups.length === 1) throw new Error("withoutPiece: this shape has only one piece. Leave out the whole shape instead.");
    const parts = groups.map((group, i) => i + 1 === number ? change : new Shape(selectedFaces(this.mesh, group), this.origin));
    return new Shape(join(...parts.filter((s) => s !== null)).mesh, this.origin);
  }

  piece(number: number): Shape { return this.#piece("piece", number); }
  withoutPiece(number: number): Shape { return this.#piece("withoutPiece", number, null); }
  withPiece(number: number, replacement: Shape): Shape {
    if (!(replacement instanceof Shape)) throw new Error("withPiece: give a piece number and a shape to put there.");
    return this.#piece("withPiece", number, replacement);
  }

  #filterFaces(name: string, test: (center: Point) => boolean, keep: boolean): Shape {
    if (typeof test !== "function") throw new Error(`${name}: give a test for the middle of each face, such as ([x]) => x > 0.`);
    const { f } = call(op.faceCenters, [], [], [{ ...this.mesh, layers: [] }]);
    const chosen: number[] = [];
    for (let i = 0; i < f.length; i += 3) {
      const yes = test([f[i]!, f[i + 1]!, f[i + 2]!]);
      if (typeof yes !== "boolean") throw new Error(`${name}: return true or false for each face.`);
      if (yes === keep) chosen.push(i / 3);
    }
    if (!chosen.length) throw new Error(`${name}: no faces remain. Check the test against this shape's bounds.`);
    return new Shape(selectedFaces(this.mesh, chosen), this.origin);
  }

  /** Keep whole faces by their centres, even on an open surface. */
  keepFaces(test: (center: Point) => boolean): Shape { return this.#filterFaces("keepFaces", test, true); }
  /** Remove whole faces without filling the opening. */
  cutFaces(test: (center: Point) => boolean): Shape { return this.#filterFaces("cutFaces", test, false); }

  /** Surface area, signed volume when closed, and counts for the shape as it stands. */
  measure(): { vertices: number; faces: number; triangles: number; pieces: number; openEdges: number; area: number; volume?: number } {
    // On a bent face, area and volume depend on the diagonal. Use the same one as the file.
    const bare = triangulated({ ...this.mesh, layers: [] });
    const { f, i } = call(op.measure, [], [], [bare]);
    return {
      vertices: bare.co.length / 3, faces: this.mesh.starts.length - 1, triangles: i[1]!, pieces: i[2]!, openEdges: i[0]!,
      area: f[7]!, ...(i[0] || !i[1] ? {} : { volume: f[6]! }),
    };
  }

  /** Its corner points, each once. */
  get points(): Point[] {
    const { co } = this.mesh;
    return Array.from({ length: co.length / 3 }, (_, i): Point => [co[i * 3]!, co[i * 3 + 1]!, co[i * 3 + 2]!]);
  }
  /** Moves only the place it turns around: a door's hinge, the top of an arm. */
  pivot(x: number, y: number, z: number): Shape {
    return new Shape(this.mesh, [need("pivot", "x", x), need("pivot", "y", y), need("pivot", "z", z)]);
  }

  /** Every point through `f`. The shape keeps its faces. */
  move(f: (p: Point) => Point): Shape {
    if (typeof f !== "function") throw new Error("move: it takes a function of a point, to bend a shape: .move(([x, y, z]) => [x, y + x * x, z]). To shift all of it, write .at(0, 1, 0), or .up(1).");
    const { co } = this.mesh;
    const next = new Float64Array(co.length);
    for (let i = 0; i < co.length; i += 3) {
      const p = f([co[i]!, co[i + 1]!, co[i + 2]!]);
      next[i] = need("move", "x", p[0]);
      next[i + 1] = need("move", "y", p[1]);
      next[i + 2] = need("move", "z", p[2]);
    }
    const from = this.mesh.co;
    // A morph still ends where `f` puts the place it went to before.
    const layers = this.#morphs((d, i) => {
      if (!d[0] && !d[1] && !d[2]) return d;
      const p = f([from[i]! + d[0], from[i + 1]! + d[1], from[i + 2]! + d[2]]);
      return [p[0] - next[i]!, p[1] - next[i + 1]!, p[2] - next[i + 2]!];
    });
    // Which way a finished file said its faces look is no longer true.
    return new Shape({ ...this.mesh, co: next, layers: layers.filter((l) => l.id !== NORMAL) }, this.origin);
  }
  #morphs(f: (d: Point, i: number) => Point, packed = false): Layer[] {
    return this.mesh.layers.map((l) => {
      // A file holds all morphs side by side on each point. A matrix moves each offset as a direction.
      if (!leads(l) && !(packed && l.id === MORPH)) return l;
      const data = new Float64Array(l.data.length);
      for (let i = 0; i < data.length; i += 3) data.set(f([l.data[i]!, l.data[i + 1]!, l.data[i + 2]!], i), i);
      return { ...l, data };
    });
  }

  /** Which bones move it, once the model is `moving`: `sword.follow("hand")` holds it stiffly to one,
   * `sleeve.follow(["LeftUpperArm", "LeftLowerArm"])` bends it softly with these and no others, and
   * `leg.follow((p) => ({ hip: p[1], knee: 1 - p[1] }))` shares each point as you say. Where `f` gives nothing, a point follows the
   * bones near it, as all do without this. `brow.follow(face)` rides on another shape: it takes the bones and the morphs of the nearest place
   * on it, so it goes along with every face that one makes. What stands off it can say where it is rooted: `lash.follow(face, (p) => root)`. */
  follow(bones: Shape, root?: (p: Point) => Point): Shape;
  follow(bones: string | readonly string[] | ((p: Point) => { [bone: string]: number | undefined } | undefined | void)): Shape;
  follow(bones: Shape | string | readonly string[] | ((p: Point) => { [bone: string]: number | undefined } | undefined | void), root?: (p: Point) => Point): Shape {
    if (bones instanceof Shape) return this.#rides(bones, root);
    const list = Array.isArray(bones) ? (bones as readonly string[]) : undefined;
    if (list ? !list.length || !list.every((b) => typeof b === "string" && b) : typeof bones !== "string" && typeof bones !== "function") throw new Error('follow: name a bone, as in sword.follow("hand"), or the bones it bends with: sleeve.follow(["LeftUpperArm", "LeftLowerArm"]), or give a function: leg.follow((p) => ({ hip: p[1], knee: 1 - p[1] })).');
    if (list) {
      const layers = this.mesh.layers.filter((l) => !held(l));
      layers.push({ id: layerOf("chain", [...new Set(list)].join("\n")), on: 0, width: 1, mixes: true, data: new Float64Array(this.mesh.co.length / 3).fill(1) });
      return new Shape({ ...this.mesh, layers }, this.origin);
    }
    const pull = new Map<string, Float64Array>();
    const n = this.mesh.co.length / 3;
    this.points.forEach((p, v) => {
      for (const [bone, much] of Object.entries((typeof bones === "string" ? { [bones]: 1 } : (bones as (p: Point) => { [bone: string]: number | undefined })(p)) ?? {})) {
        if (much === undefined) continue;
        if (typeof much !== "number" || !(much >= 0) || much === Infinity) throw new Error(`follow: "${bone}" pulls the point [${p.map((x) => +x.toFixed(3)).join(", ")}] by ${much}. It must be 0 or more.`);
        if (!pull.has(bone)) pull.set(bone, new Float64Array(n));
        pull.get(bone)![v] = much;
      }
    });
    const layers = this.mesh.layers.filter((l) => !held(l));
    for (const [bone, data] of pull) layers.push({ id: layerOf("bone", bone), on: 0, width: 1, mixes: true, data });
    return new Shape({ ...this.mesh, layers }, this.origin);
  }

  #rides(on: Shape, root: (p: Point) => Point = (p) => p): Shape {
    if (!on.mesh.corners.length) throw new Error("follow: the shape to follow has no faces. Give it a surface or name a bone.");
    const at = this.points.flatMap((p, v) => {
      const r = root(p);
      if (!Array.isArray(r) || r.length !== 3 || !r.every(Number.isFinite)) throw new Error(`follow: root at point ${v} is ${JSON.stringify(r)}. Return [x, y, z].`);
      return r;
    });
    const n = at.length / 3;
    const passed = on.mesh.layers.filter((l) => held(l) || carried(l.id)?.kind === "morph");
    if (!passed.length) throw new Error("follow: the shape to follow has no bones and no morphs of its own to hand on. Let both follow the same bone by its name.");
    const { f, i } = call(op.ride, at, [n], [{ ...on.mesh, layers: [] }]);
    const layers = passed.map((l): Layer => {
      const data = new Float64Array(n * l.width);
      // Interpolating three ones can round away from one, which would let a rigid follower come loose.
      if (held(l) && l.data.every((x) => x === 1)) return { ...l, data: data.fill(1) };
      for (let v = 0; v < n; v++) for (let c = v * 3; c < v * 3 + 3; c++) for (let a = 0; a < l.width; a++) data[v * l.width + a]! += f[c]! * l.data[i[c]! * l.width + a]!;
      return { ...l, data };
    }).filter((l) => l.data.some((x) => x !== 0));
    const own = this.mesh.layers.filter((l) => !held(l) && !layers.some((x) => x.id === l.id));
    return new Shape({ ...this.mesh, layers: [...own, ...layers] }, this.origin);
  }

  /** Another form it can take on, by name, for a clip to turn on and off: `face.morph("blink", (p) => [p[0], p[1] * 0.2, p[2]])`.
   * `f` says where each point goes, or is the same shape, built from the same pieces but placed or bent in another way. */
  morph(name: string, f: ((p: Point) => Point) | Shape): Shape {
    if (typeof name !== "string" || (!(f instanceof Shape) && typeof f !== "function")) throw new Error('morph: give a name and a function or another shape, as in .morph("wider", ([x,y,z]) => [2*x,y,z]).');
    if (["move", "turn", "scale", "loop", "ease"].includes(name)) throw new Error(`morph: "${name}" means something else in a clip. Give the morph another name.`);
    const id = layerOf("morph", name);
    const data = new Float64Array(this.mesh.co.length);
    const there = f instanceof Shape ? f.points : undefined;
    if (f instanceof Shape && !(alike(f.mesh.starts, this.mesh.starts) && alike(f.mesh.corners, this.mesh.corners)))
      throw new Error(`morph ${name}: the other shape has ${there!.length} points and ${f.mesh.starts.length - 1} faces, and this one ${this.points.length} and ${this.mesh.starts.length - 1}${there!.length === this.points.length ? ", joined in another way" : ""}. Make both from the same pieces in the same order, and only place or bend them differently.`);
    this.points.forEach((p, v) => {
      const to = there ? there[v]! : (f as (p: Point) => Point)(p);
      for (let a = 0; a < 3; a++) data[v * 3 + a] = need(`morph ${name}`, "xyz"[a]!, to?.[a]!) - p[a]!;
    });
    if (data.every((d) => d === 0)) throw new Error(`morph ${name}: it moves no point.`);
    return new Shape({ ...this.mesh, layers: [...this.mesh.layers.filter((l) => l.id !== id), { id, on: 0, width: 3, mixes: true, data }] }, this.origin);
  }

  at(x: number, y: number, z: number): Shape {
    need("at", "x", x), need("at", "y", y), need("at", "z", z);
    const co = this.mesh.co.slice();
    for (let i = 0; i < co.length; i += 3) (co[i]! += x), (co[i + 1]! += y), (co[i + 2]! += z);
    const [ox, oy, oz] = this.origin;
    placeGrids(this.mesh.co, co, [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z]);
    return new Shape({ ...this.mesh, co }, [ox + x, oy + y, oz + z]);
  }
  up = (m: number) => this.at(0, m, 0);
  down = (m: number) => this.at(0, -need("down", "m", m), 0);
  right = (m: number) => this.at(m, 0, 0);
  left = (m: number) => this.at(-need("left", "m", m), 0, 0);
  front = (m: number) => this.at(0, 0, m);
  back = (m: number) => this.at(0, 0, -need("back", "m", m));

  /** Stands it on the ground. */
  stand = () => this.up(-this.bounds.low[1]);

  #beside(name: string, axis: 0 | 1 | 2, high: boolean, other: Shape, sink: number): Shape {
    if (!(other instanceof Shape)) throw new Error(`${name}: it takes the shape to go against, as in lid.on(box). For a place, write .at(x, y, z).`);
    need(name, "sink", sink);
    const to: [number, number, number] = [0, 1, 2].map((a) => other.middle[a]! - this.middle[a]!) as never;
    to[axis] = high ? other.bounds.high[axis] - this.bounds.low[axis] - sink : other.bounds.low[axis] - this.bounds.high[axis] + sink;
    return this.at(...to);
  }
  /** Rests it on top of another shape, over its middle. `sink` pushes it in, so no gap shows. */
  on = (other: Shape, sink = 0) => this.#beside("on", 1, true, other, sink);
  under = (other: Shape, sink = 0) => this.#beside("under", 1, false, other, sink);
  rightOf = (other: Shape, sink = 0) => this.#beside("rightOf", 0, true, other, sink);
  leftOf = (other: Shape, sink = 0) => this.#beside("leftOf", 0, false, other, sink);
  inFrontOf = (other: Shape, sink = 0) => this.#beside("inFrontOf", 2, true, other, sink);
  behind = (other: Shape, sink = 0) => this.#beside("behind", 2, false, other, sink);

  /** Lays it on the surface of another shape, bent to follow it: a spot on a dome, an eye on a face, a badge, a patch, a buckle.
   * Make it around the origin with its front to +Z. What is at the origin goes to `place`: `[x, y]` is what you see there from the
   * front, and `[x, y, z]` the nearest point of the surface. `out` lifts it off, and below 0 sinks it in. */
  onto(other: Shape, place: Point | Flat, out = 0): Shape {
    if (!(other instanceof Shape)) throw new Error("onto: say what it goes on first, then where: spot.onto(cap, [0.1, 0.9]).");
    const [w, h] = this.size;
    const [x, y] = this.middle;
    if (Math.max(Math.abs(x), Math.abs(y)) > Math.max(w, h)) throw new Error(`onto: this shape lies at ${x.toFixed(3)}, ${y.toFixed(3)}, away from the origin. Make it around [0, 0, 0] with its front to +Z, and onto() takes it to its place.`);
    const r = call(op.drape, [...other.#found("onto", [place], 0)[0]!, need("onto", "out", out)], [], [this.mesh, other.mesh]);
    const refused = r.int();
    const mesh = r.mesh();
    const at: Point = [r.num(), r.num(), r.num()];
    if (refused === 2) throw new Error("onto: the surface there is much smaller or finer than this shape, so most of the shape would hang over gaps. Make it smaller, or lay it on a larger, smoother part of the surface.");
    if (refused === 1) {
      const far = r.num();
      const some = `${+Math.abs(far).toPrecision(2)} m`;
      if (far < 0) throw new Error(`onto: this shape reaches ${some} under the surface, and there is no room for that beside an edge or a corner. Lift it by out, which is ${out} now, make it thinner or smaller, or lay it further from there.`);
      throw new Error(`onto: a part of this shape, ${some} above the surface, has no room there: the surface turns up beside it, or it lies across a corner. Make it smaller or thinner, or lay it further from there.`);
    }
    return new Shape(mesh, at);
  }
  /** The point of its surface that you see at `[x, y]` from the front, or the one nearest to `[x, y, z]`, `out` above it. A list
   * gives a list: a path for a strap around a belly, places for rivets on a dome. */
  near(p: Point | Flat, out?: number): Point;
  near(p: readonly (Point | Flat)[], out?: number): Point[];
  near(p: Point | Flat | readonly (Point | Flat)[], out = 0): Point | Point[] {
    if (!Array.isArray(p as unknown)) throw new Error("near: give [x, y], [x, y, z] or a list of those points.");
    need("near", "out", out);
    return typeof p[0] === "number" ? this.#found("near", [p as Point], out)[0]! : this.#found("near", p as Point[], out);
  }
  #found(name: string, all: readonly (Point | Flat)[], out: number): Point[] {
    const flat = all[0]?.length === 2;
    for (const p of all) {
      if (!Array.isArray(p) || p.length !== (flat ? 2 : 3)) throw new Error(`${name}: a place is [x, y], as seen from the front, or [x, y, z], near the surface. This is ${JSON.stringify(p)}.`);
      p.forEach((x, a) => need(name, "xyz"[a]!, x));
    }
    const r = call(op.feet, [out, ...all.flatMap(([x, y, z = 0]) => [x, y, z])], [all.length, flat ? 1 : 0], [this.mesh]);
    const seen = r.int();
    if (seen < all.length) {
      const { low, high } = this.bounds;
      const span = (a: 0 | 1) => `${low[a].toFixed(3)} to ${high[a].toFixed(3)}`;
      throw new Error(`${name}: seen from the front, nothing of that shape is at ${all[seen]!.join(", ")}. It goes from ${span(0)} across and ${span(1)} up.`);
    }
    return all.map(() => [r.num(), r.num(), r.num()]);
  }

  // Which way it faces

  /** Turns it by degrees around an axis through the origin, right-handed, or through `about`: a shoulder, a hinge. */
  turn(axis: "x" | "y" | "z" | Point, degrees: number, about?: Point): Shape {
    need("turn", "degrees", degrees);
    if (about) return this.at(-about[0], -about[1], -about[2]).turn(axis, degrees).at(about[0], about[1], about[2]);
    const [x, y, z] = typeof axis === "string" ? ([+(axis === "x"), +(axis === "y"), +(axis === "z")] as const) : unit(axis);
    const c = cos(degrees * RAD);
    const s = sin(degrees * RAD);
    const t = 1 - c;
    return this.matrix([
      t * x * x + c, t * x * y - s * z, t * x * z + s * y, 0,
      t * x * y + s * z, t * y * y + c, t * y * z - s * x, 0,
      t * x * z - s * y, t * y * z + s * x, t * z * z + c, 0,
    ]);
  }
  /** Tips the top toward the front. */
  tilt = (degrees: number) => this.turn("x", degrees);
  /** Turns it on the spot, counter-clockwise from above. */
  spin = (degrees: number) => this.turn("y", degrees);
  /** Leans the top to the right. */
  lean = (degrees: number) => this.turn("z", -need("lean", "degrees", degrees));

  scale(x: number, y = x, z = x): Shape {
    need("scale", "x", x), need("scale", "y", y), need("scale", "z", z);
    if (!x || !y || !z) throw new Error(`scale(${x}, ${y}, ${z}) would flatten the shape. Every number must be other than 0.`);
    return this.matrix([x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0]);
  }

  /** Three rows of a matrix. One that mirrors also turns the faces, so they still look out. */
  matrix(m: readonly number[]): Shape {
    if (!m || m.length < 12 || !Number.isInteger(m.length)) throw new Error("matrix: give three rows of four numbers in one list.");
    for (let i = 0; i < 12; i++) need("matrix", "entry " + (i + 1), m[i]!);
    const { co } = this.mesh;
    const next = new Float64Array(co.length);
    const to = (x: number, y: number, z: number, r: number) => m[r * 4]! * x + m[r * 4 + 1]! * y + m[r * 4 + 2]! * z + m[r * 4 + 3]!;
    for (let i = 0; i < co.length; i += 3) for (let r = 0; r < 3; r++) next[i + r] = to(co[i]!, co[i + 1]!, co[i + 2]!, r);
    const [ox, oy, oz] = this.origin;
    const det =
      m[0]! * (m[5]! * m[10]! - m[6]! * m[9]!) - m[1]! * (m[4]! * m[10]! - m[6]! * m[8]!) + m[2]! * (m[4]! * m[9]! - m[5]! * m[8]!);
    const way = (d: Point, r: number) => m[r * 4]! * d[0] + m[r * 4 + 1]! * d[1] + m[r * 4 + 2]! * d[2];
    // A line around it grows with it.
    const wider = Math.abs(Math.abs(det) - 1) < 1e-9 ? 1 : pow(Math.abs(det), 1 / 3);
    const layers = this.#morphs((d) => [way(d, 0), way(d, 1), way(d, 2)], true).map((l) => (l.id === NORMAL ? { ...l, data: facing(l.data, m) } : wider !== 1 && carried(l.id)?.kind === "outline" ? { ...l, data: l.data.map((w) => w * wider) } : l));
    placeGrids(co, next, m);
    const mesh = { ...this.mesh, co: next, layers };
    return new Shape(det < 0 ? reversed(mesh) : mesh, [to(ox, oy, oz, 0), to(ox, oy, oz, 1), to(ox, oy, oz, 2)]);
  }

  /** The other half of something built on one side: itself, and its mirror image across an axis. */
  mirror(axis: "x" | "y" | "z" = "x"): Shape {
    return join(this, this.flip(axis));
  }
  flip(axis: "x" | "y" | "z" = "x"): Shape {
    if (axis !== "x" && axis !== "y" && axis !== "z") throw new Error('flip and mirror take an axis, "x", "y" or "z".');
    const other = this.scale(axis === "x" ? -1 : 1, axis === "y" ? -1 : 1, axis === "z" ? -1 : 1);
    // An eye still looks to the left with its lookLeft.
    const swap = ({ x: ["lookLeft", "lookRight"], y: ["lookUp", "lookDown"], z: [] } as const)[axis] as readonly string[];
    const layers = other.mesh.layers.map((l) => {
      const c = carried(l.id);
      const k = c?.kind === "morph" ? swap.indexOf(c.name) : -1;
      return k < 0 ? l : { ...l, id: layerOf("morph", swap[1 - k]!) };
    });
    return new Shape({ ...other.mesh, layers }, other.origin);
  }

  // Many of it

  /** `count` of it in a ring around the Y axis, the first where it is. */
  around(count: number): Shape {
    need("around", "count", count, 1);
    return join(...Array.from({ length: count }, (_, i) => this.spin((360 * i) / count)));
  }
  /** `count` of it in a row centred where it is, `step` apart. */
  row(count: number, step: Point): Shape {
    need("row", "count", count, 1);
    if (!Array.isArray(step) || step.length !== 3) throw new Error(`row: the step is ${JSON.stringify(step)}. Say how far apart they are as [x, y, z]: .row(${count}, [${typeof step === "number" ? step : 1}, 0, 0]).`);
    return join(
      ...Array.from({ length: count }, (_, i) => {
        const k = i - (count - 1) / 2;
        return this.at(step[0] * k, step[1] * k, step[2] * k);
      }),
    );
  }
  /** Four of it, at the corners of a rectangle this wide and deep. Each is a mirror image, so a lean goes outward. */
  corners(width: number, depth: number): Shape {
    need("corners", "width", width);
    need("corners", "depth", depth);
    return this.at(width / 2, 0, depth / 2).mirror("x").mirror("z");
  }

  // Its form

  /** Rounds every edge that turns by more than 40 degrees. A thin place gets as much as fits. */
  round(radius: number, steps = 2): Shape {
    return this.#bevel("round", radius, steps, true);
  }
  /** Cuts the edges flat instead, with a visible facet. */
  chamfer = (width: number) => this.#bevel("chamfer", width, 1, false);
  #bevel(name: string, width: number, steps: number, soft: boolean): Shape {
    need(name, "width", width, 0);
    need(name, "steps", steps, 1);
    // The sides of a round form of few sides are no edges.
    const bends = this.mesh.layers.find((l) => l.id === CREASE)?.data;
    const over = bends && bends[0]! > 40 && bends[0]! <= 65 && bends.every((b) => b === bends[0]) ? bends[0]! : 40;
    return new Shape(call(op.bevel, [width, over], [Math.min(Math.round(steps), 16), soft ? 1 : 0], [this.mesh]).mesh(), this.origin);
  }

  /** Remove the side towards normal. Open at the plane, ready to mirror. */
  trim(at: Point, normal: Point): Shape {
    if (![at, normal].every(p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)) || !normal.some(x => x !== 0))
      throw new Error("trim: give a point on the plane and a direction towards the side to remove.");
    const r = call(op.section, [...at, ...normal, 0], [-1], [triangulated(this.mesh)]);
    if (r.int()) throw new Error("trim: no faces remain. Reverse the direction or move the plane.");
    return new Shape(r.mesh(), this.origin);
  }

  /** Sew coincident points together without combining their UVs or their normals. */
  weld(): Shape {
    const r = call(op.weld, [], [], [this.mesh]);
    const problem = r.int();
    if (problem === 1) throw new Error("weld: coincident points have different skin or morph data. Keep them separate or weld before binding.");
    if (problem) throw new Error("weld: the seam folds or overlaps. Remove duplicate faces and cut away the inside before welding.");
    return new Shape(r.mesh(), this.origin);
  }

  /** Cut across a limb with a disc and close both rims. The normal points at the part to take. */
  section(at: Point, normal: Point, radius: number, cap: Color = "#765849"): { rest: Shape; part: Shape } {
    if (![at, normal].every(p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)) ||
        !normal.some(x => x !== 0) || !Number.isFinite(radius) || radius <= 0)
      throw new Error("section: give the disc centre, a direction and a positive radius in metres.");
    const r = call(op.section, [...at, ...normal, radius], [store(material("cut", cap))], [triangulated(this.mesh)]);
    const error = r.int();
    if (error === 1) throw new Error("section: the disc did not separate one part. Centre it on a narrow place and reach just past the skin.");
    if (error) throw new Error("section: the cut needs one closed rim on each side. Move it away from holes, overlapping layers or folded faces.");
    return { rest: new Shape(r.mesh(), this.origin), part: new Shape(r.mesh(), at) };
  }

  /** One closed solid of this and the others, without the walls inside. */
  union = (...others: Shape[]) => this.#boolean("union", 0, others);
  /** This without the others: holes, slots, a hollow. Let them stick out, so no thin skin is left. */
  cut = (...others: Shape[]) => this.#boolean("cut", 1, others);
  /** Only where this and all the others are. */
  keep = (...others: Shape[]) => this.#boolean("keep", 2, others);
  #boolean(name: string, how: number, others: Shape[]): Shape {
    if (!others.length) throw new Error(`${name}: give it at least one other shape.`);
    others.forEach((o, i) => {
      if (!(o instanceof Shape)) throw new Error(`${name}: argument ${i + 1} is not a shape.`);
    });
    // Far from the origin, numbers are coarse. A move by whole powers of two takes nothing from them.
    const wide = Math.max(...this.size, 1e-9);
    const step = 2 ** Math.ceil(Math.log2(wide));
    const far = this.middle.map((x) => (Math.abs(x) > 64 * wide ? Math.round(x / step) * step : 0)) as [number, number, number];
    const away = far.some((x) => x);
    const all = [this, ...others].map((s) => (away ? s.at(-far[0], -far[1], -far[2]) : s));
    const r = call(op.boolean, [], [how, all.length], all.map((s) => s.mesh));
    if (r.int()) throw new Error(`${name}: these shapes meet in a way the engine can't solve yet, which is a bug in the engine. Moving one of them by a millimetre may get past it.`);
    const found = all.map(() => r.int());
    const who = (k: number) => (k ? `argument ${k}` : "this shape");
    const lost = found.indexOf(NOT_A_PLACE);
    if (lost >= 0) throw new Error(`${name}: ${who(lost)} has a point that isn't a number, or is too far away.`);
    const open = found.indexOf(OPEN);
    if (open >= 0) throw new Error(`${name}: ${who(open)} has a hole, so it has no inside. Close it: a loft or a tube without { open: true }, a sheet with a thickness, as plate(outline, depth) has. To put it beside the others as it is, write join.`);
    const made = r.mesh();
    if (!made.corners.length) throw new Error(name === "cut" ? "cut: nothing is left. The other shape covers all of this one." : "keep: the shapes don't meet, so nothing is left.");
    const back = new Shape(made, this.origin);
    return away ? new Shape(back.at(...far).mesh, this.origin) : back;
  }

  /** One new skin around everything, of even squares this large: parts that overlap grow together, and what is thinner than a square
   * may go. Colours, materials, bones and morphs stay where they were. */
  remesh(size: number): Shape {
    need("remesh", "size", size, 0);
    const { layers } = this.mesh;
    const mats = layers.find((l) => l.id === MATERIAL);
    for (const id of new Set(mats?.data ?? [0])) {
      const m = materials[id]!;
      if (m.image || m.bumps || m.finish || m.shine) throw new Error(`remesh: ${m.name ? `the material "${m.name}"` : "a material of this shape"} has a picture, which can't follow onto new faces. Remesh first, then put the picture on.`);
    }
    const long = Math.max(...this.size);
    const thin = Math.min(...this.size);
    const some = (x: number) => +x.toPrecision(2);
    const r = call(op.remesh, [size], [], [this.mesh]);
    const trouble = r.int();
    if (trouble === 1 || (trouble && !thin)) throw new Error("remesh: this shape has a hole, so it has no inside to put a skin around. Close it first, or build it from closed shapes: a sheet needs a thickness, as plate(outline, depth) has.");
    if (trouble === 2 || size === 0) throw new Error(`remesh: squares of ${size} m are too small for a shape of ${some(long)} m. Try ${some(long / 200)}.`);
    if (trouble === 3) throw new Error(`remesh: nothing of this shape is as thick as a square of ${size} m. Try ${some(thin / 4)}.`);
    return new Shape(r.mesh(), this.origin);
  }
  /** Evens out bumps and corners: every point goes half way to the middle of its neighbours, this many times over. It gets a little
   * smaller each time, and needs points to move: a box has only its corners, so `remesh` it first. */
  relax(times = 1): Shape {
    if (!Number.isInteger(times) || times < 1 || times > 1000) throw new Error(`relax: times is ${times}. It must be a whole number from 1 to 1000.`);
    const { mesh } = this;
    const n = mesh.co.length / 3;
    const pull = new Float64Array(n).fill(0.5);
    const relaxed = (co: Float64Array) => call(op.relax, pull, [times, n], [{ ...mesh, co, layers: [] }]).mesh().co;
    const co = relaxed(mesh.co);
    // A morph ends at the relaxed form of where it went.
    const layers = mesh.layers.filter((l) => l.id !== NORMAL).map((l) => {
      if (carried(l.id)?.kind === "hand" && l.width === 3) return { ...l, data: l.data.map((d, i) => d + mesh.co[i]! - co[i]!) };
      if (l.id !== MORPH && carried(l.id)?.kind !== "morph") return l;
      const data = new Float64Array(l.data.length);
      for (let k = 0; k < l.width; k += 3) {
        const to = relaxed(mesh.co.map((x, i) => x + l.data[((i / 3) | 0) * l.width + k + (i % 3)]!));
        to.forEach((x, i) => (data[((i / 3) | 0) * l.width + k + (i % 3)] = x - co[i]!));
      }
      return { ...l, data };
    });
    return new Shape({ ...mesh, co, layers }, this.origin);
  }
  /** The smooth body that these faces are the cage of. Each time cuts every face in four; the form is the same after one, only finer.
   * It lies inside the cage. `sharp` says by place how sharp the edges stay: 1 for always, 0.5 for half, 0 or nothing for not at all. An
   * edge counts when both its ends and its middle do. A number is for all of them, so 1 keeps the form and gives it points to bend. */
  subdivide(times = 2, sharp?: number | ((p: Point) => number | undefined | void)): Shape {
    if (typeof sharp === "number") return this.subdivide(times, () => sharp);
    if (!Number.isInteger(times) || times < 1 || times > 8) throw new Error(`subdivide: times is ${times}. It must be a whole number from 1 to 8.`);
    if (sharp !== undefined && typeof sharp !== "function") throw new Error("subdivide: say which edges stay sharp by place: .subdivide(2, ([x, y, z]) => (y < 0 ? 1 : 0)).");
    const { corners, starts } = this.mesh;
    const makes = (n: number) => corners.length * 2 * 4 ** (n - 1);
    if (makes(times) > MANY) {
      let fits = times;
      while (fits && makes(fits) > MANY) fits--;
      throw new Error(`subdivide: ${times} ${times > 1 ? "times make" : "time makes"} ${makes(times).toLocaleString("en")} triangles, and ${MANY.toLocaleString("en")} is the most. ${fits ? `Write .subdivide(${fits}) for ${makes(fits).toLocaleString("en")}.` : "It is meant for shapes of few faces, and this one is fine enough. For softer bumps use .relax(times)."}`);
    }
    const held: number[] = [];
    if (sharp) {
      const at = this.points;
      const ask = (p: Point) => {
        const s = sharp(p) ?? 0;
        if (!(s >= 0 && s <= 1)) throw new Error(`subdivide: sharp gave ${s} at ${p.map((x) => +x.toPrecision(3)).join(", ")}. Give a number from 0 to 1.`);
        return s;
      };
      const ends = at.map(ask);
      for (let f = 0; f + 1 < starts.length; f++) {
        for (let c = starts[f]!; c < starts[f + 1]!; c++) {
          const [a, b] = [corners[c]!, corners[c + 1 === starts[f + 1] ? starts[f]! : c + 1]!];
          const [p, q] = [at[a]!, at[b]!];
          const s = Math.min(ends[a]!, ends[b]!, ask([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2]));
          // Sharp for so many steps, and then smooth. After three, no more than a thin rim is left to see.
          held.push(s === 1 ? 1e9 : s * 3);
        }
      }
    }
    return new Shape(call(op.subdivide, held, [times, held.length], [this.mesh]).mesh(), this.origin).smooth();
  }
  /** Split faces as the GLB writer does. Points stay where they are. */
  triangulate(): Shape {
    return new Shape(triangulated(this.mesh), this.origin);
  }

  /** At most this many triangles, taken away where it shows least. Edges between colours and materials hold longest. */
  simplify(triangles: number): Shape {
    if (!Number.isInteger(triangles) || triangles < 1) throw new Error(`simplify: triangles is ${triangles}. It must be a whole number of 1 or more.`);
    const count = (m: Mesh) => m.corners.length - 2 * (m.starts.length - 1);
    if (count(this.mesh) <= triangles) return this;
    const mesh = call(op.simplify, [], [triangles], [this.mesh]).mesh();
    const left = count(mesh);
    if (left > triangles) throw new Error(`simplify: this shape can't go below ${left} triangles without a tear or a fold, and ${triangles} were asked for. Ask for ${left}, or leave out some of its pieces.`);
    return new Shape(mesh, this.origin);
  }

  /** Narrows toward the top, to `top` of its width there. */
  taper(top: number): Shape {
    need("taper", "top", top);
    const { low } = this.bounds;
    const tall = this.size[1] || 1;
    const [mx, , mz] = this.middle;
    return this.move(([x, y, z]) => {
      const k = 1 + ((top - 1) * (y - low[1])) / tall;
      return [mx + (x - mx) * k, y, mz + (z - mz) * k];
    });
  }
  /** Turns the top this many degrees against the bottom. Needs rings along its height to bend at. */
  twist(degrees: number): Shape {
    need("twist", "degrees", degrees);
    const { low } = this.bounds;
    const tall = this.size[1] || 1;
    return this.move(([x, y, z]) => {
      const a = ((degrees * (y - low[1])) / tall) * RAD;
      return [x * cos(a) + z * sin(a), y, z * cos(a) - x * sin(a)];
    });
  }

  // Its surface

  #made(face: number): Material {
    const l = this.mesh.layers.find((l) => l.id === MATERIAL);
    return materials[l ? l.data[face]! : 0]!;
  }
  /** `had`: the colours painted so far, with the material's own colour in them. Paint covers what a shape is made of. */
  #paint(f: (p: Point, had: readonly [number, number, number], face: number) => readonly number[]): Shape {
    const { co, corners } = this.mesh;
    const old = this.mesh.layers.find((l) => l.id === COLOR);
    const data = new Float64Array(corners.length * 4);
    let face = 0;
    for (let c = 0; c < corners.length; c++) {
      while (this.mesh.starts[face + 1]! <= c) face++;
      const v = corners[c]! * 3;
      const base = this.#made(face).base;
      if (this.#made(face).line) {
        for (let k = 0; k < 4; k++) data[c * 4 + k] = old ? old.data[c * 4 + k]! : 1;
        continue;
      }
      const had = old ? ([old.data[c * 4]! * base[0], old.data[c * 4 + 1]! * base[1], old.data[c * 4 + 2]! * base[2]] as const) : base;
      const to = f([co[v]!, co[v + 1]!, co[v + 2]!], had, face);
      for (let k = 0; k < 4; k++) data[c * 4 + k] = to[k] ?? 1;
    }
    return this.#layer({ id: COLOR, on: 2, width: 4, mixes: true, data }).#material({ base: [1, 1, 1] });
  }
  #layer(layer: Layer): Shape {
    return new Shape({ ...this.mesh, layers: [...this.mesh.layers.filter((l) => l.id !== layer.id), layer] }, this.origin);
  }
  /** Draws its front into a picture with clear gaps, and gives a light sheet that shows it from both sides and bends as this did: a
   * twig of modelled leaves as a card of a few triangles. It stands where this stood. Copies share the one picture, after `finish`
   * too. `faces` are how many it has across and along. */
  card({ name = "leaves", size = 512, faces = [2, 3] }: { name?: string; size?: number; faces?: readonly [across: number, along: number] } = {}): Shape {
    if (![128, 256, 512, 1024, 2048].includes(size)) throw new Error(`card: a picture of ${size} pixels doesn't work everywhere. Use 256, 512 or 1024.`);
    if (!Array.isArray(faces) || faces.length !== 2) throw new Error("card: faces are [across, along], as in { faces: [2, 3] }.");
    const [across, up] = faces.map((n, k) => count("card", `faces ${k ? "along" : "across"}`, n, 1)) as [number, number];
    const used = [...new Set(this.mesh.layers.find((l) => l.id === MATERIAL)?.data ?? [0])];
    for (const k of used) {
      const m = materials[k]!;
      if (m.cut && m.image) throw new Error("card: this is a card already. Copies of it share its picture, so place it with .at and .turn.");
      if (m.glass || m.glow.some((x) => x > 0)) throw new Error(`card: ${m.glass ? "glass" : "what glows"} can't be drawn on a card. Make that part a shape of its own.`);
    }
    const [w, h, deep] = this.size;
    const long = Math.max(w, h);
    if (!(Math.min(w, h) > 0) || Math.min(w, h) < deep * 0.15) throw new Error(`card: it draws what is seen from the front, and from there this is ${+w.toPrecision(2)} wide, ${+h.toPrecision(2)} high and ${+deep.toPrecision(2)} deep: nearly on edge. Turn its broad side to the front first: .${w < h ? "spin" : "tilt"}(90).card().`);
    // As fine one way as the other, or finer.
    const pixels = (x: number) => {
      let n = size;
      while (n > 64 && (n / 2) * 1.2 >= (x / long) * size) n /= 2;
      return n;
    };
    const [wide, high] = [pixels(w), pixels(h)];
    const drawn = this.#aged({ amount: 0, size: Math.min(size * 2, 2048), larger: true, seed: 0, big: Math.hypot(...this.size), low: this.bounds.low[1], tall: h });
    const kinds = Math.max(...drawn.mesh.layers.find((l) => l.id === MATERIAL)!.data) + 1;
    const [first] = drawn.mesh.layers.find((l) => l.id === MATERIAL)!.data;
    const { image, bumps } = materials[first!]!;
    const { size: square, rgb } = painted.get(image!)!;
    const raised = bumps && heights.get(bumps)!.high;
    const inks = new Int32Array(square * square);
    for (let k = 0; k < inks.length; k++) inks[k] = (rgb[k * 3]! << 16) | (rgb[k * 3 + 1]! << 8) | rgb[k * 3 + 2]!;
    const r = call(op.card, flatten(Float64Array, [materials.slice(0, kinds).flatMap((m) => m.base), raised ?? []]), flatten(Int32Array, [[wide, high, across, up, square, raised ? 1 : 0, kinds], inks]), [drawn.mesh]);
    const covered = r.num();
    if (covered < 0.02) throw new Error("card: seen from the front there is next to nothing of this shape. Make its leaves larger or thicker, or turn it.");
    if (covered > 0.9) throw new Error("card: this shape fills its whole picture, so there are no gaps to cut out. A plate() is lighter. For a card, leave air between the leaves.");
    const n = wide * high;
    const { rough } = materials[used[0]!]!;
    const made: Material = {
      name: `${CARDS}: ${name}`, base: [1, 1, 1], rough, metal: 0, glow: [0, 0, 0], glass: 0, double: true, cut: true,
      image: { name, png: png({ width: wide, height: high, rgb: r.bytes.slice(0, n * 4) }) },
      bumps: { name: `${name} bumps`, png: png({ width: wide, height: high, rgb: r.bytes.slice(n * 4) }) },
    };
    const mesh = r.mesh();
    return new Shape(mesh, this.origin).#layer({ id: MATERIAL, on: 1, width: 1, mixes: false, data: new Float64Array(mesh.starts.length - 1).fill(store(made)) });
  }
  /** Lays it along a line, as it would have grown there: its bottom at the first point, its top at the last, and the rest in proportion.
   * Make it upright around the Y axis. A leafy card arches or hangs like this, and it needs a few faces along to bend at. */
  along(line: readonly Point[]): Shape {
    if (!Array.isArray(line) || line.length < 2 || !line.every((p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite))) throw new Error("along: it takes a line of two places or more: twig.along([[0, 2, 0], [0, 2.1, 0.4], [0, 1.2, 0.6]]).");
    if (line.some((p, k) => k > 0 && p.every((x: number, a: number) => x === line[k - 1]![a]))) throw new Error("along: the line has the same place twice in a row. Leave one out.");
    if (!(this.size[1] > 0)) throw new Error("along: this shape has no height, so nothing of it goes along the line. Make it upright first.");
    const points = line.length > 2 ? curve(line as readonly Point[], 6) : line;
    return new Shape(call(op.led, points.flat(), [points.length], [this.mesh]).mesh(), line[0]!);
  }
  /** Gives sheets the light of a whole form, so that a crown of cards has one light side and one dark one: that of `form`, a ball
   * around the crown for instance, or without one that of a soft egg around them all. Join the cards first. Only what shows on both sides
   * turns its front that way: a blade of grass with a triangle for each side keeps both. */
  lit(form?: Shape): Shape {
    if (form !== undefined && !(form instanceof Shape)) throw new Error("lit: it takes a shape whose light these cards get, as in crown.lit(ball(1.5).up(3)), or nothing.");
    const double = used(this).filter((k) => materials[k]!.double);
    return new Shape(call(op.lit, [], [form ? 1 : 0, double.length, ...double], form ? [this.mesh, form.mesh] : [this.mesh]).mesh(), this.origin);
  }
  /** One colour, or a fade from the bottom to the top through several. */
  color(...colors: [Color, ...Color[]]): Shape {
    if (!colors.length) throw new Error('color: give a colour, as in .color("#ffdf9a").');
    if (this.mesh.starts.length > 1 && this.#made(0).shaded) throw new Error("color: this has its picture already, painted or finished, and a colour would only darken that. Colour it first, then paint it, and finish it last.");
    const stops = colors.map(linear);
    if (stops.length === 1) return this.#paint(() => stops[0]!);
    const { low } = this.bounds;
    const tall = this.size[1] || 1;
    // Only corner points hold a colour, and a box has none in the middle.
    const fine = stops.length > 2 ? this.#rows(stops.slice(1, -1).map((_, k) => low[1] + (tall * (k + 1)) / (stops.length - 1)), tall / (stops.length - 1) / 2) : this;
    return fine.#paint(([, y]) => {
      const t = Math.min(Math.max((y - low[1]) / tall, 0), 1) * (stops.length - 1);
      const k = Math.min(Math.floor(t), stops.length - 2);
      return [0, 1, 2].map((c) => stops[k]![c]! + (stops[k + 1]![c]! - stops[k]![c]!) * (t - k));
    });
  }
  /** The same form with points at these heights, on the edges that go up more than `least`, and with faces that bulge nowhere inward cut in two there. */
  #rows(heights: readonly number[], least: number): Shape {
    let { mesh } = this;
    for (const h of heights) {
      const { co, starts, corners, layers } = mesh;
      const at = Array.from(co);
      const old = co.length / 3;
      const known = new Map<number, number>();
      /** For each new vertex, and for each new corner, the two it lies between and how far along. */
      const born: [number, number, number][] = [];
      const cut: [number, number, number][] = [];
      const [to, face]: [number[], number[]] = [[0], []];
      const next: number[] = [];
      for (let f = 0; f + 1 < starts.length; f++) {
        const [from, end] = [starts[f]!, starts[f + 1]!];
        const loop: { v: number; c: [number, number, number]; fresh: boolean }[] = [];
        for (let c = from; c < end; c++) {
          const d = c + 1 < end ? c + 1 : from;
          const [a, b] = [corners[c]!, corners[d]!];
          loop.push({ v: a, c: [c, c, 0], fresh: false });
          const [p, q] = [co[a * 3 + 1]!, co[b * 3 + 1]!];
          const tiny = least * 1e-3;
          if (Math.abs(p - q) <= least || Math.min(p, q) > h - tiny || Math.max(p, q) < h + tiny) continue;
          // Both faces of an edge get the same point.
          const [i, j] = a < b ? [a, b] : [b, a];
          const t = (h - co[i * 3 + 1]!) / (co[j * 3 + 1]! - co[i * 3 + 1]!);
          let v = known.get(i * old + j);
          if (v === undefined) {
            known.set(i * old + j, (v = at.length / 3));
            at.push(co[i * 3]! + (co[j * 3]! - co[i * 3]!) * t, h, co[i * 3 + 2]! + (co[j * 3 + 2]! - co[i * 3 + 2]!) * t);
            born.push([i, j, t]);
          }
          loop.push({ v, c: [c, d, a < b ? t : 1 - t], fresh: true });
        }
        const [x, y] = loop.flatMap((l, k) => (l.fresh ? [k] : []));
        const two = loop.filter((l) => l.fresh).length === 2 && this.#bulges(co, corners.subarray(from, end));
        for (const part of two ? [[...loop.slice(0, x! + 1), ...loop.slice(y)], loop.slice(x, y! + 1)] : [loop]) {
          for (const l of part) next.push(l.v), cut.push(l.c);
          to.push(next.length);
          face.push(f);
        }
      }
      const mixed = (l: Layer, ends: [number, number, number][]) =>
        Float64Array.from(ends.flatMap(([a, b, t]) => Array.from({ length: l.width }, (_, k) => {
          const [x, y] = [l.data[a * l.width + k]!, l.data[b * l.width + k]!];
          return l.mixes ? x + (y - x) * t : t < 0.5 ? x : y;
        })));
      mesh = {
        co: Float64Array.from(at), starts: Int32Array.from(to), corners: Int32Array.from(next),
        layers: layers.map((l) => ({ ...l, data: l.on === 0 ? flatten(Float64Array, [l.data, mixed(l, born)]) : mixed(l, l.on === 1 ? face.map((f) => [f, f, 0]) : cut) })),
      };
    }
    return new Shape(mesh, this.origin);
  }
  /** Whether a face turns the same way at every corner. */
  #bulges(co: Float64Array, face: Int32Array): boolean {
    const at = (k: number): Point => { const v = face[k % face.length]! * 3; return [co[v]!, co[v + 1]!, co[v + 2]!]; };
    const cross = (k: number): Point => {
      const [a, b, c] = [at(k), at(k + 1), at(k + 2)];
      const [p, q] = [[b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - b[0], c[1] - b[1], c[2] - b[2]]] as [Point, Point];
      return [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
    };
    const turns = Array.from(face, (_, k) => cross(k));
    const sum = turns.reduce((s, t) => [s[0] + t[0], s[1] + t[1], s[2] + t[2]], [0, 0, 0] as Point);
    return turns.every((t) => t[0] * sum[0] + t[1] * sum[1] + t[2] * sum[2] >= 0);
  }
  /** A colour chosen for each corner point, blending between them. With `size`, one for each pixel of a picture that many pixels
   * wide, laid over the whole shape: then `here` also tells where its edges and hollows are. Return nothing to leave the colour. */
  paint(f: (p: Point, here: Here) => Ink, size?: number | { size: number; reach?: number; hard?: boolean }): Shape {
    if (typeof f !== "function") throw new Error('paint: give a function that colours a point, as in .paint(([,y]) => y > 0 ? "#fff" : "#222").');
    if (size !== undefined) return this.#picture(f, typeof size === "number" ? { size } : size);
    // Corner points hold a colour. More than that needs a picture, and so does asking what a corner can't tell.
    let more = false;
    const far = <T>(x: T): T => ((more = true), x);
    const colored = this.#paint((p, had, face) => {
      if (more) return had;
      const material = this.#made(face);
      const c = f(p, { color: had, get normal() { return far<Point>([0, 0, 0]); }, get edge() { return far(0); }, get hollow() { return far(0); }, get open() { return far(1); }, get along() { return far<Point>([0, 1, 0]); }, rough: material.rough, metal: material.metal, material });
      more ||= typeof c === "object" && !Array.isArray(c);
      return c && !more ? linear(c as Color) : had;
    });
    return more ? this.#picture(f, { size: 1024 }) : colored;
  }
  #picture(f: (p: Point, here: Here) => Ink, { size, reach, hard }: { size: number; reach?: number; hard?: boolean }): Shape {
    sized(size);
    const before = this.mesh.layers.find((l) => l.id === MATERIAL);
    if (before && [...new Set(before.data)].some((k) => cutOut(materials[k]!))) throw new Error("paint: a card has its picture already. Paint the twig before .card(), or tint a card with .color().");
    const old = this.#before();
    const ready = this.#paint((_, c) => c);
    const clear = [...new Set(ready.mesh.layers.find((l) => l.id === MATERIAL)?.data ?? [])].filter((k) => materials[k]!.glass > 0);
    // What a function can't ask for isn't worked out.
    const asked = askedOf(f);
    const alone = !asked.size;
    const kept = [...old.values()];
    const [rougher, glowing, bumpy] = [kept.some((o) => o.finish), kept.some((o) => o.shine), kept.some((o) => o.bumps)];
    // How open each place is goes into the picture of the finish. Without one, only `here` could ask for it.
    const soon = asked.has("open") || rougher || /rough|metal/.test(String(f));
    const tints = ready.mesh.layers.find((l) => l.id === COLOR)!.data;
    const even = tints.every((x, k) => x === tints[k % 4]);
    const [bends, was] = [asked.has("edge") || asked.has("hollow"), kept.some((o) => o.image || o.finish || o.shine || o.bumps)];
    const wants = (asked.has("normal") ? 1 : 0) + (even ? 0 : 2) + (bends ? 4 : 0) + (was ? 8 : 0) + (soon ? 16 : 0);
    const laid = (wants: number) => call(op.unwrap, [reach ?? Math.hypot(...this.size) * 0.02], [size, hard ? 1 : 0, wants, clear.length, ...clear], [ready.mesh]);
    const r = laid(wants);
    const pieces = r.int();
    if (pieces) throw crowded("paint", pieces, size);
    const mesh = r.mesh();
    const { f: under, i: places } = r.rest();
    const n = places.length / 2;
    // The numbers of each pixel: where it is, and then what was asked for: the way it faces, its colour, its edge and hollow, its place
    // in the old picture, how open.
    const EACH = 3 + (wants & 1 ? 3 : 0) + (wants & 2 ? 3 : 0) + (wants & 4 ? 2 : 0) + (wants & 8 ? 2 : 0) + (wants & 16 ? 1 : 0);
    const NORMAL = 3;
    const COLORS = NORMAL + (wants & 1 ? 3 : 0);
    const EDGE = COLORS + (wants & 2 ? 3 : 0);
    const OLD = EDGE + (wants & 4 ? 2 : 0);
    const OPEN = OLD + (wants & 8 ? 2 : 0);
    // The brightest each named material gets. Its picture is a share of that, so a game that changes the material's colour still
    // changes the whole surface, with all that is painted on it.
    const base = new Map<number, [number, number, number]>();
    for (const k of new Set(before?.data ?? [0])) base.set(k, materials[k]!.name ? ([...materials[k]!.base] as [number, number, number]) : [1, 1, 1]);
    const bright = Math.max(1, ...new Set(before?.data ?? [0]).values().flatMap((m) => materials[m]!.glow));
    const kind = (face: number) => (before ? before.data[face]! : 0);
    const p = new Painted(n, { rougher, glowing, bumpy }, bright, old, base, { NORMAL: asked.has("normal") ? NORMAL : -1, COLORS: even ? -1 : COLORS, EDGE: bends ? EDGE : -1, OLD: was ? OLD : -1, OPEN: soon ? OPEN : -1 }, even ? [tints[0]!, tints[1]!, tints[2]!] : [1, 1, 1], f, alone);
    if (asked.has("along")) p.ways = longways(ready.mesh);
    for (let k = 0; k < n; k++) (p.face = places[k * 2 + 1]!), p.first(k, under, k * EACH, kind(places[k * 2 + 1]!));
    let opened = false;
    const open = () => {
      if (opened || !p.rougher) return;
      opened = true;
      let from = under;
      let [each, at] = [EACH, OPEN];
      if (!soon) {
        const again = laid(16);
        again.int();
        again.mesh();
        [from, each, at] = [again.rest().f, 4, 3];
      }
      for (let k = 0; k < n; k++) p.finishes[k * 3] = fiftieth(from[k * each + at]!);
    };
    open();
    // Where a pixel is far from the one beside it, an edge runs through it: four places inside it are asked, so that the edge is
    // smooth and not made of steps.
    if (!hard) smoothed();
    open();
    // Which pixel, its colour, and then its finish and its glow if there are any.
    const many = 2 + (p.rougher ? 1 : 0) + (p.glowing ? 1 : 0);
    const marks = new Int32Array(3 + n * many);
    marks.set([size, (p.rougher ? 1 : 0) + (p.glowing ? 2 : 0) + (p.bumpy ? 4 : 0), n]);
    const spots = new Float64Array(p.bumpy ? n * 4 : 0);
    const { inks, tones, finishes, glows, high } = p;
    let [last, full, share] = [-1, base.values().next().value!, false];
    for (let k = 0, i = 3; k < n; k++) {
      const of = kind(places[k * 2 + 1]!);
      if (of !== last) {
        last = of;
        full = base.get(of)!;
        share = full[0] !== 1 || full[1] !== 1 || full[2] !== 1;
      }
      const o = k * 3;
      if (share) for (let q = 0; q < 3; q++) tones[o + q] = stored(full[q] ? inks[o + q]! / full[q]! : 1);
      marks[i++] = places[k * 2]!;
      marks[i++] = (tones[o]! << 16) | (tones[o + 1]! << 8) | tones[o + 2]!;
      if (p.rougher) marks[i++] = (finishes[o]! << 16) | (finishes[o + 1]! << 8) | finishes[o + 2]!;
      if (p.glowing) marks[i++] = (glows[o]! << 16) | (glows[o + 1]! << 8) | glows[o + 2]!;
      if (!p.bumpy) continue;
      spots[k * 4] = high[k]!;
      for (let a = 0; a < 3; a++) spots[k * 4 + 1 + a] = under[k * EACH + a]!;
    }
    return this.#hung(mesh, call(op.finish, spots, marks), size, base, bright, { hard });
    function smoothed(): void {
      // Which of them each pixel is, counted from 1, or 0.
      const planar = new Int32Array(2 + places.length + Math.ceil((9 * n) / 4));
      planar.set([size, n]);
      planar.set(places, 2);
      const channels = new Uint8Array(planar.buffer, (2 + places.length) * 4);
      channels.set(p.tones);
      channels.set(p.finishes, 3 * n);
      channels.set(p.glows, 6 * n);
      const spot = call(op.paintEdges, [], planar).i;
      const edges = spot.subarray(size * size);
      const inside = new Float64Array(EACH);
      // A quarter of the way to the pixel beside it, or away from the one before it at the end of a patch.
      const quarter = (k: number, of: number, step: number, room: number, to: Float64Array) => {
        to.fill(0);
        for (let side = 1; side > -2; side -= 2) {
          const next = room + side < 0 || room + side >= size ? -1 : spot[places[k * 2]! + step * side]! - 1;
          if (next < 0 || kind(places[next * 2 + 1]!) !== of) continue;
          for (let q = 0; q < EACH; q++) to[q] = (under[next * EACH + q]! - under[k * EACH + q]!) * 0.25 * side;
          // Its place in the picture it had jumps from patch to patch.
          if (was && Math.abs(to[OLD]!) + Math.abs(to[OLD + 1]!) > 0.008) to[OLD] = to[OLD + 1] = 0;
          return;
        }
      };
      const [across, down] = [new Float64Array(EACH), new Float64Array(EACH)];
      const sum = new Float64Array(9);
      for (let k = 0; k < n; k++) {
        if (!edges[k]) continue;
        const to = places[k * 2]!;
        const of = kind(places[k * 2 + 1]!);
        quarter(k, of, 1, to % size, across);
        quarter(k, of, size, (to / size) | 0, down);
        sum.fill(0);
        p.face = places[k * 2 + 1]!;
        for (let s = 0; s < 4; s++) {
          const x = s & 1 ? 1 : -1;
          const y = s & 2 ? 1 : -1;
          for (let q = 0; q < EACH; q++) inside[q] = under[k * EACH + q]! + across[q]! * x + down[q]! * y;
          p.ink(inside, 0, of);
          for (let q = 0; q < 8; q++) sum[q]! += (q < 3 ? Math.min(Math.max(p.made[q]!, 0), 1) : p.made[q]!) / 4;
        }
        p.keep(k, of, sum);
      }
    }
  }
  /** The pictures each of its materials had. */
  #before() {
    return new Map([...new Set(this.mesh.layers.find((l) => l.id === MATERIAL)?.data ?? [0])].map((k) => {
      const { image, finish, shine, bumps } = materials[k]!;
      if (bumps && !heights.has(bumps)) throw new Error("paint: this has a normal map that was not painted here, which can't be laid out anew. Paint first, and give the material its `bumps` after.");
      return [k, { bumps: bumps && heights.get(bumps), image: image && everyPixel(image), finish: finish && everyPixel(finish), shine: shine && everyPixel(shine) }] as const;
    }));
  }
  /** The laid-out mesh with the pictures the kernel made for it. `base` is the colour each material's picture is a share of.
   * What it is made of stays under paint, and is drawn into a finish. */
  #hung(mesh: Mesh, r: Reply, size: number, base: Map<number, [number, number, number]>, bright: number, { hard, done }: { hard?: boolean; done?: boolean }): Shape {
    const [rougher, glowing, bumpy] = [r.int(), r.int(), r.int()];
    let at = 0;
    const take = (n: number) => r.bytes.subarray(at, (at += n));
    const filled = take(size * size);
    const laid = (name: string, what: 0 | 1 | 2) => picture(name, size, what, filled, take(size * size * 3), Boolean(hard));
    const relief = (): Texture => {
      const high = new Float32Array(r.bytes.buffer, r.bytes.byteOffset + at, size * size);
      at += size * size * 4;
      const made = laid("bumps", 2);
      heights.set(made, { size, high });
      return made;
    };
    const all = {
      ...(bumpy ? { bumps: relief() } : {}),
      image: laid("paint", 0),
      ...(rougher ? { rough: 1, metal: 1, shaded: true, finish: laid("finish", 1) } : {}),
    };
    const shining = glowing ? { glow: [bright, bright, bright] as const, shine: laid("glow", 0) } : {};
    const plain = { id: MATERIAL, on: 1, width: 1, mixes: false, data: new Float64Array(mesh.starts.length - 1) } as const;
    return new Shape(mesh, this.origin).#layer(this.mesh.layers.find((l) => l.id === MATERIAL) ?? plain).#material((_, k) => ({ base: base.get(k)!, ...(done ? { kind: undefined } : {}), ...all, ...shining }));
  }
  static {
    aged = (shape, use) => shape.#aged(use);
    drawn = (shape, how) => shape.#drawn(how);
    unlit = (shape) => shape.#material({ unlit: true });
    dull = (shape) => shape.#material({ kind: undefined, bumps: undefined, finish: undefined, shaded: undefined, rough: 1, metal: 0 });
    crowned = (cards, rest) => {
      const { corners, layers } = cards.mesh;
      const { f } = call(op.crown, [], cutters(cards), [cards.mesh, rest?.mesh ?? { co: new Float64Array(0), starts: Int32Array.of(0), corners: new Int32Array(0), layers: [] }]);
      const had = layers.find((l) => l.id === COLOR);
      const data = new Float64Array(corners.length * 4).fill(1);
      for (let c = 0; c < corners.length; c++) for (let q = 0; q < 3; q++) data[c * 4 + q] = (had ? had.data[c * 4 + q]! : 1) * f[c * 3 + q]!;
      return cards.#layer({ id: COLOR, on: 2, width: 4, mixes: true, data });
    };
  }
  /** How large one picture for all of it must be, so that what was drawn on more than a little of it stays as sharp as it was: 1024 or 2048. */
  #sharp(): number {
    const { co, starts, corners, layers } = this.mesh;
    const of = layers.find((l) => l.id === MATERIAL)?.data;
    const areas = new Map<number, number>();
    let all = 0;
    for (let f = 0; f + 1 < starts.length; f++) {
      // Half the length of the sum of the cross products around it.
      const sum = [0, 0, 0];
      for (let c = starts[f]! + 1; c + 1 < starts[f + 1]!; c++) {
        const [o, p, q] = [corners[starts[f]!]! * 3, corners[c]! * 3, corners[c + 1]! * 3];
        for (let a = 0; a < 3; a++) {
          const [u, v] = [(a + 1) % 3, (a + 2) % 3];
          sum[a]! += (co[p + u]! - co[o + u]!) * (co[q + v]! - co[o + v]!) - (co[p + v]! - co[o + v]!) * (co[q + u]! - co[o + u]!);
        }
      }
      const area = Math.sqrt(sum[0]! ** 2 + sum[1]! ** 2 + sum[2]! ** 2) / 2;
      const k = of?.[f] ?? 0;
      areas.set(k, (areas.get(k) ?? 0) + area);
      all += area;
    }
    // How much of the surface has a drawing finer than 1024 pixels can hold.
    let fine = 0;
    for (const [k, area] of areas) {
      const { image } = materials[k]!;
      const wide = image ? (painted.get(image)?.size ?? 0) : 0;
      if (wide * Math.sqrt(all / area) > 1024 * 1.25) fine += area;
    }
    return fine > all * 0.05 ? 2048 : 1024;
  }
  #aged(use: Use): Shape {
    const { amount, size = this.#sharp(), seed, big, low, tall, cards } = use;
    sized(size);
    const old = this.#before();
    const floats: ArrayLike<number>[] = [[big * 0.012, amount, big, low, tall]];
    // Five chances: broad, fine, tarnish, dents and grain.
    const ints: ArrayLike<number>[] = [[size, seed + 1, seed + 2, seed + 3, seed + 4, seed + 5, old.size]];
    const pixels = (p: Pixels | undefined) => {
      ints.push([p?.width ?? 0, p?.height ?? 0]);
      if (p) ints.push(new Int32Array(p.rgba.length / 4).map((_, k) => (p.rgba[k * 4]! << 16) | (p.rgba[k * 4 + 1]! << 8) | p.rgba[k * 4 + 2]!));
    };
    for (const [k, { image, finish, shine, bumps }] of old) {
      const m = materials[k]!;
      ints.push([k, m.glass > 0 ? 1 : 0, m.kind ? (m.kind === "wood" && m.wood ? KINDS.length + WOODS.indexOf(m.wood) : KINDS.indexOf(m.kind)) + 1 : 0]);
      floats.push([...(m.name ? m.base : [1, 1, 1]), m.rough, m.metal, ...m.glow]);
      for (const p of [image, finish, shine]) pixels(p);
      ints.push([bumps?.size ?? 0]);
      if (bumps) floats.push(bumps.high);
    }
    // Every corner's colour written down, on the materials as they were.
    const { mesh: inked } = this.#paint((_, c) => c);
    const layers = [...inked.layers.filter((l) => l.id !== MATERIAL), ...this.mesh.layers.filter((l) => l.id === MATERIAL)];
    ints.push(use.opened ? withBytes([size], use.opened) : [0], cards ? cutters(cards) : [0]);
    const r = call(op.worn, flatten(Float64Array, floats), flatten(Int32Array, ints), [{ ...inked, layers }, ...(cards ? [cards.mesh] : [])]);
    const pieces = r.int();
    // The script didn't ask for this size, so take a larger one.
    if (pieces && (use.larger || !use.size) && size < 2048) return this.#aged({ ...use, size: size * 2, larger: true });
    if (pieces) throw crowded("finish", pieces, size);
    const mesh = r.mesh();
    const base = new Map([...old.keys()].map((k) => [k, [r.num(), r.num(), r.num()] as [number, number, number]]));
    const made = this.#hung(mesh, r, size, base, Math.max(1, ...[...old.keys()].flatMap((k) => materials[k]!.glow)), { done: true });
    const had = made.mesh.layers.find((l) => l.id === MATERIAL)!.data;
    const { finish } = materials[had[0]!]!;
    if (finish) again.set(finish, { shape: this, use: { ...use, size }, had });
    return made;
  }

  #drawn({ size, light, shade, reach, lift }: { size: number; light: Point; shade: Color; reach: number; lift: number }): Shape {
    sized(size);
    const floats: number[] = [...light, reach, lift, ...linear(shade).slice(0, 3)];
    const ints: ArrayLike<number>[] = [[size, used(this).length]];
    for (const k of used(this)) {
      const { image } = materials[k]!;
      const p = image && everyPixel(image);
      ints.push([k, p?.width ?? 0, p?.height ?? 0]);
      if (p) ints.push(new Int32Array(p.rgba.length / 4).map((_, i) => (p.rgba[i * 4]! << 16) | (p.rgba[i * 4 + 1]! << 8) | p.rgba[i * 4 + 2]!));
    }
    // Every corner's colour written down, on the materials as they were.
    const colored = this.#paint((_, c) => c).mesh.layers.find((l) => l.id === COLOR)!;
    const r = call(op.comic, floats, flatten(Int32Array, ints), [{ ...this.mesh, layers: [...this.mesh.layers.filter((l) => l.id !== COLOR), colored] }]);
    const pieces = r.int();
    if (pieces && size < 2048) return this.#drawn({ size: size * 2, light, shade, reach, lift });
    if (pieces) throw crowded("comic", pieces, size);
    // Its colours are in the picture now, and light has no more to say about it.
    const plain = { kind: undefined, bumps: undefined, finish: undefined, shaded: undefined, shine: undefined, rough: 1, metal: 0, unlit: true } as const;
    return this.#hung(r.mesh(), r, size, new Map(used(this).map((k) => [k, [1, 1, 1]])), 1, {}).#material(plain);
  }

  #eachFace(f: (index: number, middle: Point, normal: Point) => void): void {
    const { co, starts, corners } = this.mesh;
    for (let k = 0; k + 1 < starts.length; k++) {
      const sum: [number, number, number] = [0, 0, 0];
      const n = starts[k + 1]! - starts[k]!;
      for (let c = starts[k]!; c < starts[k + 1]!; c++) for (let a = 0; a < 3; a++) sum[a]! += co[corners[c]! * 3 + a]! / n;
      // Newell's sum over the sides, which a bent face has too.
      const way: [number, number, number] = [0, 0, 0];
      for (let c = 0; c < n; c++) {
        const [p, q] = [corners[starts[k]! + c]! * 3, corners[starts[k]! + ((c + 1) % n)]! * 3];
        for (let a = 0; a < 3; a++) way[a]! += (co[p + ((a + 1) % 3)]! - co[q + ((a + 1) % 3)]!) * (co[p + ((a + 2) % 3)]! + co[q + ((a + 2) % 3)]!);
      }
      const long = Math.sqrt(way[0] ** 2 + way[1] ** 2 + way[2] ** 2) || 1;
      f(k, sum, [way[0] / long, way[1] / long, way[2] / long]);
    }
  }

  /** Sets the place in a picture for each corner. The same point may have a different place on each face. */
  uv(f: (p: Point, here: { normal: Point; middle: Point; face: number; corner: number; material: Material; uv?: Flat }) => Flat): Shape {
    if (typeof f !== "function") throw new Error("uv: give a function of a point, as in .uv(([x, y]) => [x, y]).");
    const { co, starts, corners, layers } = this.mesh;
    const old = layers.find((l) => l.id === UV);
    const data = new Float64Array(corners.length * 2);
    this.#eachFace((face, middle, normal) => {
      const material = this.#made(face);
      for (let c = starts[face]!; c < starts[face + 1]!; c++) {
        const v = corners[c]! * 3;
        const uv: Flat | undefined = old && [old.data[c * 2]!, old.data[c * 2 + 1]!];
        const corner = c - starts[face]!;
        const pair = f([co[v]!, co[v + 1]!, co[v + 2]!], { normal, middle, face, corner, material, uv });
        if (!Array.isArray(pair) || pair.length !== 2 || ![pair[0], pair[1]].every((x) => typeof x === "number" && Number.isFinite(Math.fround(x))))
          throw new Error(`uv: face ${face}, corner ${corner} needs two finite numbers. Give back [u, v], as in .uv(([x, y]) => [x, y]).`);
        data[c * 2] = pair[0];
        data[c * 2 + 1] = pair[1];
      }
    });
    return this.#layer({ id: UV, on: 2, width: 2, mixes: true, data });
  }

  /** Touch up the colour picture already on each material, in the same UVs as .uv().
   * Sample the original with at(u, v). Return nothing to keep a pixel. Alpha always stays. */
  retouch(f: (uv: Flat, here: {
    color: Mixed; at: (u: number, v: number) => Mixed; material: Material; width: number; height: number
  }) => Color | undefined | void): Shape {
    if (typeof f !== "function") throw new Error('retouch: give a function of [u, v], as in .retouch(([u]) => u < 0.1 ? "#fff" : undefined).');
    if (!this.materials.some((m) => !m.line && m.image))
      throw new Error("retouch: this shape has no colour picture. Use .paint(f, 512) to make one.");
    // A picture can be shared with another part, a different material or even a finish map.
    // Read from the original all the way through. Copy only when an RGB byte changes.
    let changed = false;
    const result = this.#material((material) => {
      const { image } = material;
      if (!image) return {};
      const { width, height, each, data } = pixelsOf(image.png);
      const read = (i: number): Mixed => [LIGHT[data[i]!]!, LIGHT[data[i + 1]!]!, LIGHT[data[i + 2]!]!];
      const at = (u: number, v: number): Mixed => {
        if (!(Number.isFinite(u) && Number.isFinite(v) && u >= 0 && u <= 1 && v >= 0 && v <= 1))
          throw new Error(`retouch: "${material.name}" has no pixel at [${u}, ${v}]. Give at(u, v) two numbers from 0 to 1.`);
        const x = Math.min(width - 1, Math.floor(u * width));
        const y = Math.min(height - 1, Math.floor((1 - v) * height));
        return read((y * width + x) * each);
      };
      let rgb: Uint8Array | undefined;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const i = (y * width + x) * each;
        const ink = f([(x + 0.5) / width, 1 - (y + 0.5) / height], { color: read(i), at, material, width, height });
        if (ink === undefined) continue;
        const light = linear(ink);
        for (let c = 0; c < 3; c++) {
          const byte = stored(light[c]!);
          if (byte !== data[i + c]) (rgb ??= new Uint8Array(data))[i + c] = byte;
        }
      }
      if (!rgb) return {};
      changed = true;
      return { image: { ...image, png: png({ width, height, rgb }) } };
    });
    return changed ? result : this;
  }

  /** A colour chosen for each whole face, from its middle and the way it looks. Return nothing to leave the colour there. */
  paintFaces(f: (middle: Point, face: { normal: Point }) => Color | undefined | void): Shape {
    if (typeof f !== "function") throw new Error('paintFaces: give a function that colours a face, as in .paintFaces((_, {normal}) => normal[1] > 0 ? "#fff" : "#222").');
    const picked: (readonly number[] | undefined)[] = [];
    this.#eachFace((k, middle, normal) => {
      const color = f(middle, { normal });
      const paint = color ? linear(color) : undefined;
      for (let c = this.mesh.starts[k]!; c < this.mesh.starts[k + 1]!; c++) picked.push(paint);
    });
    let c = 0;
    return this.#paint((_, had) => picked[c++] ?? had);
  }

  #material(change: Partial<Material> | ((m: Material, k: number) => Partial<Material>)): Shape {
    const n = this.mesh.starts.length - 1;
    const old = this.mesh.layers.find((l) => l.id === MATERIAL);
    const data = new Float64Array(n);
    const to = new Map<number, number>();
    for (let f = 0; f < n; f++) {
      const was = old ? old.data[f]! : 0;
      if (!to.has(was)) to.set(was, materials[was]!.line ? was : store({ ...materials[was]!, ...(typeof change === "function" ? change(materials[was]!, was) : change) }));
      data[f] = to.get(was)!;
    }
    return this.#layer({ id: MATERIAL, on: 1, width: 1, mixes: false, data });
  }
  /** The materials in order of first use, once each. */
  get materials(): Material[] {
    return used(this).map((k) => materials[k]!);
  }

  /** As .of, for selected faces. Return nothing to keep a face and its paint. */
  ofFaces(f: (middle: Point, face: { normal: Point; material: Material; face: number }) => Material | undefined | void): Shape {
    if (typeof f !== "function") throw new Error("ofFaces: choose a material by face. For one on the whole shape, write .of(material).");
    const { layers, starts } = this.mesh;
    const data = new Float64Array(starts.length - 1);
    const colors = layers.find((l) => l.id === COLOR);
    const paint = colors?.data.slice();
    const known = new Map<Material, number>();
    this.#eachFace((face, middle, normal) => {
      const material = this.#made(face);
      const next = material.line ? undefined : f(middle, { normal, material, face });
      if (next !== undefined) {
        if (!next || typeof next !== "object" || !("rough" in next))
          throw new Error(`ofFaces: face ${face} needs a material. Give back material("oak", "#853") or leave the face as it is.`);
        paint?.fill(1, starts[face]! * 4, starts[face + 1]! * 4);
      }
      const m = next ?? material;
      if (!known.has(m)) known.set(m, store(m));
      data[face] = known.get(m)!;
    });
    const made = this.#layer({ id: MATERIAL, on: 1, width: 1, mixes: false, data });
    return colors && paint ? made.#layer({ ...colors, data: paint }) : made;
  }

  /** Makes the whole shape of one material, without the colours painted on it before. */
  of(m: Material): Shape {
    if (!m || typeof m !== "object" || !("rough" in m)) throw new Error('of: this is not a material. Make one with material("gold", "#fdb679").');
    const bare = new Shape({ ...this.mesh, layers: this.mesh.layers.filter((l) => l.id !== COLOR) }, this.origin);
    const now = store(m);
    return bare.#layer({ id: MATERIAL, on: 1, width: 1, mixes: false, data: Float64Array.from({ length: this.mesh.starts.length - 1 }, (_, f) => (this.#made(f).line ? this.mesh.layers.find((l) => l.id === MATERIAL)!.data[f]! : now)) });
  }

  // The line around it

  /** A dark line around it in any engine, `width` wide on the whole: heavier below and on the side away from the light, thinner where the form is
   * thin, and none where that is too small to have one. Where one part stands in front of another, the line runs between them.
   * What is done to the shape afterwards, it goes along with. The line is a second skin, made when the file is written. 0 takes it away. */
  outline(width: number, color: Color = INKY, light: Point = SUN): Shape {
    need("outline", "width", width, 0);
    const layers = this.mesh.layers.filter((l) => carried(l.id)?.kind !== "outline");
    if (!width) return new Shape({ ...this.mesh, layers }, this.origin);
    const skip = lineless(this);
    const data = call(op.lines, [width, ...unit(light)], [skip.length, ...skip], [{ ...this.mesh, layers: layers.filter((l) => l.id === MATERIAL) }]).f;
    return new Shape({ ...this.mesh, layers: [...layers, { id: layerOf("outline", linear(color).slice(0, 3).join(" ")), on: 0, width: 1, mixes: true, data }] }, this.origin);
  }

  /** Gives what it is made of a name, so a game can find it. */
  named = (material: string) => {
    if (typeof material !== "string") throw new Error('named: give a material name, as in .named("Brass").');
    return this.#material({ name: material });
  };
  /** 0 is a mirror and 1 is chalk. Shapes start at 0.6. */
  rough = (amount: number) => this.#material({ rough: share("rough", "amount", amount) });
  /** Metal, brushed or cast. Each word like this says how rough it is, too, and `finish` gives it grain. */
  metal = (rough = 0.35) => this.#material({ metal: 1, rough: share("metal", "rough", rough), kind: undefined });
  /** Rings and fibres, which run the long way through every piece: `.wood()` carved, `.wood("brushed")` in broad painted tones, `.wood("plain")`
   * planed smooth, `.wood("weathered")` grey and split. A number says how rough it is: `.wood(0.35)`, `.wood("plain", 0.35)`. */
  wood = (look: Wood | number = "carved", rough = look === "weathered" ? 0.85 : 0.62) => {
    if (typeof look === "number") return this.#is("wood", look);
    if (look !== "carved" && !WOODS.includes(look)) throw new Error(`wood: ${JSON.stringify(look)} is no look of wood. There are "carved", ${WOODS.map((w) => `"${w}"`).join(", ")}, and a number says how rough it is.`);
    return this.#is("wood", rough, look === "carved" ? undefined : look);
  };
  leather = (rough = 0.5) => this.#is("leather", rough);
  cloth = (rough = 0.9) => this.#is("cloth", rough);
  stone = (rough = 0.84) => this.#is("stone", rough);
  /** Glazed clay, enamel, varnish: it shines, and is deeper in hollows. */
  glaze = (rough = 0.25) => this.#is("glaze", rough);
  /** Skin and what is alive. It stays clean. */
  skin = (rough = 0.72) => this.#is("skin", rough);
  /** A living trunk, a branch or a root: plates with furrows along it, and no shine. */
  bark = (rough = 0.92) => this.#is("bark", rough);
  /** Leaves, grass and petals: soft, each piece a little warmer or cooler than the next, with a rib and faint veins. */
  leaf = (rough = 0.8) => this.#is("leaf", rough);
  #is = (kind: Kind, rough: number, wood?: Material["wood"]) => this.#material({ kind, wood, metal: 0, rough: share(kind, "rough", rough) });
  /** Gives off light. Strength 1 shows the colour as it is. Past 2 it burns out to white, unless the game darkens the scene. A list of colours fades from the bottom to the top. */
  glow(color: Color | readonly Color[], strength = 1): Shape {
    if (typeof color !== "string" && !Array.isArray(color)) throw new Error('glow: give a colour or a list of colours, then an optional strength. Try .glow("#ffdf9a", 2).');
    need("glow", "strength", strength, 0);
    if (typeof color === "string" || typeof color[0] === "number") {
      const [r, g, b] = linear(color as Color);
      return this.#material({ glow: [r * strength, g * strength, b * strength] });
    }
    const stops = (color as readonly Color[]).map(linear);
    if (stops.length < 2) throw new Error('glow: a fade needs two colours or more, from the bottom to the top: .glow(["#d9571a", "#ffe08a"]).');
    const had = this.mesh.layers.find((l) => l.id === MATERIAL);
    for (const k of new Set(had?.data ?? [0])) if (materials[k]!.image) throw new Error("glow: this already has a painted picture. Let it glow first and paint it after, or give back { glow } while painting.");
    const { low } = this.bounds;
    const tall = this.size[1] || 1;
    const { co, corners } = this.mesh;
    const data = new Float64Array(corners.length * 2);
    for (let c = 0; c < corners.length; c++) {
      data[c * 2] = 0.5;
      // Kept off the ends, where the picture would start over.
      data[c * 2 + 1] = 0.01 + 0.98 * ((co[corners[c]! * 3 + 1]! - low[1]) / tall);
    }
    const high = 64;
    const rgb = new Uint8Array(4 * high * 3);
    for (let y = 0; y < high; y++) {
      const t = (1 - (y + 0.5) / high) * (stops.length - 1);
      const k = Math.min(Math.floor(t), stops.length - 2);
      for (let q = 0; q < 12; q++) rgb[y * 12 + q] = stored(stops[k]![q % 3]! + (stops[k + 1]![q % 3]! - stops[k]![q % 3]!) * (t - k));
    }
    return this.#layer({ id: UV, on: 2, width: 2, mixes: true, data })
      .#material({ glow: [strength, strength, strength], shine: { name: "glow", png: png({ width: 4, height: high, rgb }) } });
  }
  /** Lets this much light through, 0 to 1. */
  glass = (clear = 0.7) => this.#material({ glass: share("glass", "clear", clear), rough: 0.1 });

  /** Shades edges as smooth when they turn by less than `degrees`. Shapes start at 40; 180 rounds everything. */
  smooth(degrees = 180): Shape {
    need("smooth", "degrees", degrees);
    return this.#layer({ id: CREASE, on: 1, width: 1, mixes: false, data: new Float64Array(this.mesh.starts.length - 1).fill(degrees) });
  }
  /** Let broad faces guide the light across smaller ones. Choose the smooth edges first. */
  weighted(by: "area" | "area and angle" = "area"): Shape {
    if (by !== "area" && by !== "area and angle") throw new Error('weighted: write .weighted() for area, or .weighted("area and angle").');
    return new Shape(call(WEIGHTED, [], [by === "area" ? 0 : 1], [this.mesh]).mesh(), this.origin);
  }
  /** Shows every face as its own flat facet, those of a round edge too. */
  flat = () => new Shape({ ...this.mesh, layers: this.mesh.layers.filter((l) => l.id !== SOFT) }, this.origin).smooth(0);
}

/** A shape as the faces whose material is so, and the rest. */
export function parted(s: Shape, so: (m: Material) => boolean): { rest?: Shape; those?: Shape } {
  const of = s.mesh.layers.find((l) => l.id === MATERIAL)?.data;
  const known = new Map<number, boolean>();
  const is = of && Array.from(of, (k) => known.get(k) ?? (known.set(k, so(materials[k]!)), known.get(k)!));
  if (!is?.includes(true)) return { rest: s };
  if (!is.includes(false)) return { those: s };
  const runs = (which: boolean) => is.flatMap((c, f) => (c === which && is[f - 1] !== which ? [f] : [])).map((from) => {
    let to = from;
    while (is[to] === which) to++;
    return new Shape(faces(s.mesh, from, to), s.origin);
  });
  return { rest: join(...runs(false)), those: join(...runs(true)) };
}

/** The faces from `from` up to `to` as a mesh of their own. */
export function faces(m: Mesh, from: number, to: number): Mesh {
  return selectedFaces(m, Array.from({ length: to - from }, (_, i) => from + i));
}

/** Keep a single vertex map across non-adjacent faces, including all corner attributes at seams. */
function selectedFaces(m: Mesh, chosen: number[]): Mesh {
  const starts = new Int32Array(chosen.length + 1);
  const vertices = new Map<number, number>();
  const source: number[] = [];
  const corners: number[] = [];
  for (const [i, f] of chosen.entries()) {
    for (let c = m.starts[f]!; c < m.starts[f + 1]!; c++) {
      const v = m.corners[c]!;
      if (!vertices.has(v)) vertices.set(v, vertices.size);
      corners.push(vertices.get(v)!);
      source.push(c);
    }
    starts[i + 1] = corners.length;
  }
  const indices = [[...vertices.keys()], chosen, source];
  function gather(values: Float64Array, on: number, width: number) {
    const order = indices[on]!;
    const data = new Float64Array(order.length * width);
    for (let i = 0; i < order.length; i++)
      for (let k = 0; k < width; k++) data[i * width + k] = values[order[i]! * width + k]!;
    return data;
  }
  return { co: gather(m.co, 0, 3), starts, corners: Int32Array.from(corners),
    layers: m.layers.map((l) => ({ ...l, data: gather(l.data, l.on, l.width) })) };
}

const used = (s: Shape): number[] => [...new Set(s.mesh.layers.find((l) => l.id === MATERIAL)?.data ?? [0])];
/** The materials of a shape that get no line around them: what is seen through, sheets with gaps, and the line itself. */
const lineless = (s: Shape): number[] => used(s).filter((k) => materials[k]!.glass > 0 || materials[k]!.pane || cutOut(materials[k]!) || materials[k]!.line);

const formed = new WeakMap<Shape, Shape | null>();
/** A shape without the line around it, for whoever measures or judges its form. Nothing where it is all line. */
export function form(s: Shape): Shape | undefined {
  if (!formed.has(s)) formed.set(s, parted(s, (m) => !!m.line).rest ?? null);
  return formed.get(s) ?? undefined;
}

const around = new WeakMap<Shape, Shape>();
/** A shape with the second skin that shows as the line around it, for files and pictures. */
export function lined(s: Shape): Shape {
  const lines = s.mesh.layers.filter((l) => carried(l.id)?.kind === "outline");
  if (!lines.length) return s;
  let made = around.get(s);
  if (made) return made;
  const layers = s.mesh.layers.filter((l) => !lines.includes(l));
  const [skip, both] = [lineless(s), used(s).filter((k) => materials[k]!.double)];
  const bare = { ...s.mesh, layers: layers.filter((l) => l.on === 0 || l.id === MATERIAL) };
  const skins = lines.flatMap(({ id, data }) => {
    if (data.every((w) => w === 0)) return [];
    const mesh = call(op.hull, data, [skip.length, both.length, ...skip, ...both, data.length], [bare]).mesh();
    if (mesh.starts.length < 2) return [];
    const base = carried(id)!.name.split(" ").map(Number) as [number, number, number];
    const k = store({ name: "Outline", base, rough: 1, metal: 0, glow: [0, 0, 0], glass: 0, double: false, unlit: true, line: true });
    return [new Shape({ ...mesh, layers: [...mesh.layers, { id: MATERIAL, on: 1, width: 1, mixes: false, data: new Float64Array(mesh.starts.length - 1).fill(k) }] }, s.origin)];
  });
  made = new Shape(join(new Shape({ ...s.mesh, layers }, s.origin), ...skins).mesh, s.origin);
  around.set(s, made);
  return made;
}

/** Triangles that no model of a game needs in one shape. */
const MANY = 200_000;
const DEFAULTS: Record<number, readonly number[]> = { [COLOR]: WHITE, [CREASE]: [40], [MATERIAL]: [0], [UV]: [0, 0] };

/** Puts shapes together as one, each as it is. Where they overlap, both stay: use `union` to cut the inside away. */
export function join(...shapes: Shape[]): Shape {
  if (shapes.length === 0) throw new Error("join: give it at least one shape.");
  if (shapes.length === 1) return shapes[0]!;
  const all = shapes.map((s, i) => {
    if (!(s instanceof Shape)) throw new Error(`join: argument ${i + 1} is not a shape.`);
    return s.mesh;
  });
  const sum = (f: (m: Mesh) => number) => all.reduce((n, m) => n + f(m), 0);
  const co = new Float64Array(sum((m) => m.co.length));
  const starts = new Int32Array(sum((m) => m.starts.length - 1) + 1);
  const corners = new Int32Array(sum((m) => m.corners.length));
  const kinds = new Map<number, Layer>();
  // Parts that change into more or fewer forms than others have wider or narrower rows of the same kind.
  for (const m of all) for (const l of m.layers) if ((kinds.get(l.id)?.width ?? 0) < l.width) kinds.set(l.id, l);
  const layers = [...kinds.values()].map((l) => ({
    ...l,
    data: new Float64Array([co.length / 3, starts.length - 1, corners.length][l.on]! * l.width),
  }));
  let v = 0;
  let f = 0;
  let c = 0;
  for (const m of all) {
    co.set(m.co, v * 3);
    for (let k = 1; k < m.starts.length; k++) starts[f + k] = m.starts[k]! + c;
    for (let k = 0; k < m.corners.length; k++) corners[c + k] = m.corners[k]! + v;
    for (const to of layers) {
      const at = [v, f, c][to.on]! * to.width;
      const from = m.layers.find((l) => l.id === to.id);
      const n = [m.co.length / 3, m.starts.length - 1, m.corners.length][to.on]! * to.width;
      if (from?.width === to.width) to.data.set(from.data, at);
      else if (from) for (let k = 0; k < n / to.width; k++) for (let j = 0; j < from.width; j++) to.data[at + k * to.width + j] = from.data[k * from.width + j]!;
      else for (let k = 0; k < n; k++) to.data[at + k] = DEFAULTS[to.id]?.[k % to.width] ?? 0;
    }
    v += m.co.length / 3;
    f += m.starts.length - 1;
    c += m.corners.length;
  }
  // Pieces made in one place still turn around it. Pieces from different places turn around the model's middle.
  const [first] = shapes as [Shape];
  const together = shapes.every((s) => s.origin.every((x, a) => x === first.origin[a]));
  joinGrids(all, co);
  return new Shape({ co, starts, corners, layers }, together ? first.origin : [0, 0, 0]);
}

export interface BlendOptions {
  /** At most this many triangles. Without it, as many as look round at that size. */
  triangles?: number;
  /** Over how many metres colours fade where two shapes meet: the radius, unless you say otherwise. 0 makes a sharp line. */
  fade?: number;
}
/** A shape, or a shape and the radius it has for itself: `[nose, 0.01]`. */
export type Blending = Shape | readonly [shape: Shape, radius: number];

/** One closed skin in which the shapes flow into each other, as clay does. `radius` is that of the hollow between them: a finger of that
 * size smoothed it. `blend(0.05, body, head, join(armL, armR), [nose, 0.01])`. Shapes joined first don't flow into each other. */
export function blend(radius: number, ...shapes: Blending[]): Shape;
export function blend(radius: number, ...shapes: [...Blending[], BlendOptions]): Shape;
export function blend(radius: number, ...given: (Blending | BlendOptions)[]): Shape {
  if ((radius as unknown) instanceof Shape || Array.isArray(radius)) throw new Error("blend: the radius comes first: blend(0.05, body, head).");
  need("blend", "radius", radius, 0);
  const last = given.at(-1);
  const options = last && !(last instanceof Shape) && !Array.isArray(last) && typeof last === "object" ? (given.slice(-1)[0] as BlendOptions) : undefined;
  const { triangles, fade = radius, ...rest } = options ?? {};
  for (const word of Object.keys(rest)) throw new Error(`blend: there is no option ${word}. There are triangles and fade.`);
  if (triangles !== undefined && (!Number.isInteger(triangles) || triangles < 100 || triangles > MANY)) throw new Error(`blend: triangles is ${triangles}. It must be a whole number from 100 to ${MANY}. Leave it out for as many as look round.`);
  need("blend", "fade", fade, 0);
  const radii: number[] = [];
  const shapes = (options ? given.slice(0, -1) : given).map((g, i) => {
    const [s, r] = Array.isArray(g) ? (g as [Shape, number]) : [g as Shape, undefined];
    if (!(s instanceof Shape)) throw new Error(`blend: argument ${i + 2} is not a shape. Write blend(radius, body, head, …), and [nose, 0.01] for one with a radius of its own.`);
    if (Array.isArray(g) && (g.length !== 2 || typeof r !== "number" || !(r >= 0) || !Number.isFinite(r))) throw new Error(`blend: argument ${i + 2} is a list. It must be a shape and its radius, as [nose, 0.01]. To put shapes together without letting them flow, write join(a, b).`);
    if (!s.mesh.corners.length) throw new Error(`blend: argument ${i + 2} is empty.`);
    radii.push(r ?? -1);
    return s;
  });
  if (!shapes.length) throw new Error("blend: give it at least one shape after the radius: blend(0.05, body, head).");
  const all = join(...shapes);
  const used = [...new Set(all.mesh.layers.find((l) => l.id === MATERIAL)?.data ?? [0])].map((k) => materials[k]!);
  const drawn = used.find((m) => m.image || m.bumps || m.finish || m.shine);
  if (drawn) throw new Error(`blend: ${drawn.name ? `the material "${drawn.name}"` : "a material of these shapes"} has a picture, which can't follow onto new faces. Blend first, then put the picture on.`);
  // What fades is the colour that is seen, not the share of each material's own.
  const mixed = used.some((m) => m.base.some((x, k) => x !== used[0]!.base[k]));
  const mesh = mixed ? tinted(all.mesh, (x, base) => x * base) : all.mesh;
  const some = (x: number) => +x.toPrecision(2);
  const r = call(op.blend, [radius, fade, ...radii], [shapes.length, triangles ?? 0, ...shapes.map((s) => s.mesh.starts.length - 1)], [mesh]);
  const trouble = r.int();
  const which = r.int();
  if (trouble === 4) throw new Error(`blend: ${some(triangles!)} triangles are too few for these ${shapes.length} shapes. Ask for { triangles: ${Math.ceil((which * 1.1) / 100) * 100} } or more, or leave small shapes out and join them afterwards.`);
  if (trouble) {
    const small = shapes[which]!.size;
    const who = `argument ${which + 2}, of ${small.map(some).join(" by ")} m,`;
    if (trouble === 1) throw new Error(`blend: ${who} has a hole, so it has no inside. Close it: a loft or a tube without { open: true }, a sheet with a thickness, as plate(outline, depth) has.`);
    if (trouble === 3) throw new Error(`blend: ${who} has a piece without a thickness. Give it one, or leave it out and join it afterwards: join(blend(…), leaf).`);
    throw new Error(`blend: ${who} has a piece too thin to flow into something of ${some(Math.max(...all.size))} m. Make it thicker, or leave it out and join it afterwards: join(blend(…), whisker).`);
  }
  const made = r.mesh();
  return new Shape(mixed ? tinted(made, (x, base) => (base > 0 ? x / base : 1)) : made, all.origin);
}
/** The colours of a mesh, each changed by what its material has of that colour. */
function tinted(mesh: Mesh, change: (x: number, base: number) => number): Mesh {
  const { corners, starts, layers } = mesh;
  const made = layers.find((l) => l.id === MATERIAL)?.data;
  const old = layers.find((l) => l.id === COLOR)?.data;
  const data = new Float64Array(corners.length * 4).fill(1);
  if (old) data.set(old);
  for (let f = 0; f + 1 < starts.length; f++) {
    const { base } = materials[made?.[f] ?? 0]!;
    for (let c = starts[f]!; c < starts[f + 1]!; c++) for (let k = 0; k < 3; k++) data[c * 4 + k] = change(data[c * 4 + k]!, base[k]!);
  }
  return { ...mesh, layers: [...layers.filter((l) => l.id !== COLOR), { id: COLOR, on: 2, width: 4, mixes: true, data }] };
}

/** The same change to every part, in groups within groups too. */
export const each = <T extends Parts>(parts: T, change: (shape: Shape, name: string) => Shape): T =>
  Object.fromEntries(Object.entries(parts).map(([name, part]) => [name, part instanceof Shape ? change(part, name) : part instanceof Socket ? part : each(part, change)])) as T;

/** Finishes a model again where it opens when it moves: `shapes` as they were made, and the same ones in each pose. What a wing covers
 * only while it is folded is then not black under it in a game. Gives the new number of every material that changes. */
export function reopened(shapes: Shape[], poses: () => Shape[][]): Map<number, number> {
  const out = new Map<number, number>();
  const made = (s: Shape) => s.mesh.layers.find((l) => l.id === MATERIAL)?.data ?? [];
  const used = new Set(shapes.flatMap((s) => [...new Set(made(s))]));
  const finishes = new Map<Texture, number[]>();
  for (const k of used) {
    const { finish, shaded } = materials[k]!;
    if (!finish || !shaded || !again.has(finish)) continue;
    if (!finishes.has(finish)) finishes.set(finish, []);
    finishes.get(finish)!.push(k);
  }
  if (!finishes.size) return out;
  const { mesh } = join(...shapes);
  const still = { ...mesh, layers: mesh.layers.filter((l) => [UV, MATERIAL, SHARP].includes(l.id)) };
  const stands = poses().map((all) => flatten(Float64Array, all.map((s) => s.mesh.co)));
  const clear = [...used].filter((k) => materials[k]!.glass > 0);
  for (const [finish, ours] of finishes) {
    const { size, rgb } = painted.get(finish)!;
    const red = new Uint8Array(size * size).map((_, k) => rgb[k * 3]!);
    const r = call(op.reopen, [], withBytes([size, clear.length, ours.length, stands.length, ...clear, ...ours], red), [still], stands);
    if (!r.int()) continue;
    const { shape, use, had } = again.get(finish)!;
    const now = made(aged(shape, { ...use, opened: r.bytes }));
    const first = new Map<number, number>();
    for (let i = 0; i < had.length; i++) if (!first.has(had[i]!)) first.set(had[i]!, i);
    for (const k of ours) {
      const f = first.get(k) ?? -1;
      const { image, bumps, shine, finish: lighter } = materials[now[Math.max(f, 0)]!]!;
      // One that the script changed since keeps the change.
      out.set(k, f < 0 ? store({ ...materials[k]!, image, bumps, shine, finish: lighter }) : now[f]!);
    }
  }
  return out;
}

/** What goes round in 7 to 11 sides is meant to be round, so its sides are shaded as one. With 6 or fewer they are flats, as a nut's. */
const roundish = (shape: Shape, sides: number, folds?: Folds) => (folds && !folds.sharp ? shape.smooth(75) : sides > 6 && sides < 12 ? shape.smooth(Math.min(65, (1.3 * 360) / sides)) : shape);

/** Which way faces look after a matrix has moved them. */
function facing(ways: Float64Array, m: readonly number[]): Float64Array {
  const [a, b, c, , d, e, f, , g, h, i] = m as unknown as [number, number, number, number, number, number, number, number, number, number, number];
  // The cofactors: they keep a way at right angles to its face when the matrix stretches it.
  const turned = [e * i - f * h, f * g - d * i, d * h - e * g, c * h - b * i, a * i - c * g, b * g - a * h, b * f - c * e, c * d - a * f, a * e - b * d];
  const side = a * turned[0]! + b * turned[1]! + c * turned[2]! < 0 ? -1 : 1;
  const out = new Float64Array(ways.length);
  const [xa, xb, xc, ya, yb, yc, za, zb, zc] = turned as [number, number, number, number, number, number, number, number, number];
  for (let k = 0; k < ways.length; k += 3) {
    const [p, q, r] = [ways[k]!, ways[k + 1]!, ways[k + 2]!];
    const x = side * (xa * p + xb * q + xc * r);
    const y = side * (ya * p + yb * q + yc * r);
    const z = side * (za * p + zb * q + zc * r);
    const long = Math.sqrt(x * x + y * y + z * z) || 1;
    out[k] = x / long;
    out[k + 1] = y / long;
    out[k + 2] = z / long;
  }
  return out;
}

function reversed(m: Mesh): Mesh {
  const order = new Int32Array(m.corners.length);
  for (let f = 0; f + 1 < m.starts.length; f++)
    for (let a = m.starts[f]!, b = m.starts[f + 1]! - 1; b >= m.starts[f]!; a++, b--) order[a] = b;
  return {
    ...m,
    corners: order.map((c) => m.corners[c]!),
    layers: m.layers.map((l) => {
      if (l.on !== 2) return l;
      const data = new Float64Array(l.data.length);
      for (let c = 0; c < order.length; c++) for (let k = 0; k < l.width; k++) data[c * l.width + k] = l.data[order[c]! * l.width + k]!;
      return { ...l, data };
    }),
  };
}

export function unit(p: Point): Point {
  const l = Math.sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]);
  if (!l) throw new Error("A direction of [0, 0, 0] points nowhere.");
  return [p[0] / l, p[1] / l, p[2] / l];
}

const made = (what: number, floats: ArrayLike<number>, ints: ArrayLike<number> = []) => new Shape(call(what, floats, ints).mesh());

/** Where the `k`-th of `count` things lies among `among` others laid out evenly beside them: after which one, and how far to the next. */
function spread(k: number, count: number, among: number): [number, number] {
  const at = count > 1 ? (k * (among - 1)) / (count - 1) : 0;
  return [Math.floor(at), at - Math.floor(at)];
}

type Bands = readonly (Color | readonly Color[])[];
function bands(what: string, shape: Shape, pole: readonly boolean[], sides: number, colors: Bands | undefined, closed = false): Shape {
  if (!colors) return shape;
  const rings = pole.length;
  if (!colors.length) throw new Error(`${what}: colors is empty. Give one for each ${what === "lathe" ? "point" : "ring"}, or leave it out.`);
  const list = (k: number) => (Array.isArray(colors[k]) && typeof colors[k]![0] !== "number" ? colors[k] : [colors[k]]) as Color[];
  if (closed || colors.length !== rings - 1) {
    // Any other number of them is spread evenly from the first ring to the last.
    const at = (k: number, i: number): Color => {
      const [from, part] = spread(k, rings, colors.length);
      const [a, b] = [list(from), list(part ? from + 1 : from)];
      return part ? mix(a[i % a.length]!, b[i % b.length]!, part) : a[i % a.length]!;
    };
    // A ring that is one point has one vertex, and any other has one for each side.
    const each = pole.flatMap((p, k) => Array.from({ length: p ? 1 : sides }, (_, i) => at(k, i)));
    let c = 0;
    return shape.paint(() => each[shape.mesh.corners[c++]!]);
  }
  const each: Color[] = [];
  for (let r = 0; r + 1 < pole.length; r++) if (!pole[r] || !pole[r + 1]) for (let i = 0; i < sides; i++) each.push(list(r)[i % list(r).length]!);
  // The flat ends take the colour next to them.
  if (!pole[0]) each.push(list(0)[0]!);
  each.push(list(pole.length - 2)[0]!);
  let f = 0;
  return shape.paintFaces(() => each[f++]);
}

/** A box, centred. */
export function box(width: number, height: number, depth: number): Shape {
  return made(op.box, [need("box", "width", width, 0), need("box", "height", height, 0), need("box", "depth", depth, 0)]);
}

/** A profile turned around the Y axis. Each point is [radius, height], from the bottom up the outside. A profile that comes
 * back down makes an inside: `[[0.2, 0], [0.2, 1], [0.15, 1], [0.15, 0.1], [0, 0.1]]` is a cup. One that ends where it began is the
 * outline of a ring, such as a tyre, with a hole through it.
 * `colors` has one for each point, to blend, or one for each step between them, for bands. A list repeats around it. */
export function lathe(profile: readonly Flat[], sides = 24, colors?: Bands): Shape {
  if (profile.length < 2) throw new Error("lathe: the profile needs at least 2 points.");
  sides = count("lathe", "sides", sides, 3);
  profile.forEach((p, i) => (need("lathe", `the radius of point ${i + 1}`, p[0], 0), need("lathe", `the height of point ${i + 1}`, p[1])));
  const [first, last] = [profile[0]!, profile.at(-1)!];
  const loop = profile.length > 3 && first[0] === last[0] && first[1] === last[1] && profile.every((p) => p[0] > 1e-12);
  const rows = loop ? profile.slice(0, -1) : profile;
  return bands("lathe", roundish(made(op.lathe, rows.flat(), [sides, loop ? 1 : 0, rows.length]), sides), profile.map((p) => p[0] < 1e-12), sides, colors);
}

/** An upright cylinder, centred. */
export const drum = (radius: number, height: number, sides = 24) => lathe([[radius, -height / 2], [radius, height / 2]], sides);
export const cone = (radius: number, height: number, top = 0, sides = 24) => lathe([[radius, -height / 2], [top, height / 2]], sides);

/** A ball, centred, from `sides` around and half as many up. */
export function ball(radius: number, sides = 24): Shape {
  need("ball", "radius", radius, 0);
  const n = Math.max(2, Math.round(sides / 2));
  const profile = Array.from({ length: n + 1 }, (_, i): Flat => {
    if (i === 0 || i === n) return [0, i ? radius : -radius];
    const a = (Math.PI * i) / n;
    return [radius * sin(a), -radius * cos(a)];
  });
  return lathe(profile, sides).smooth();
}

/** A ring lying flat: `radius` to the middle of the tube, `thick` across it. */
export function ring(radius: number, thick: number, sides = 32, around = 12): Shape {
  need("ring", "radius", radius, 0);
  need("ring", "thick", thick, 0);
  if (thick >= 2 * radius) throw new Error(`ring: a bar ${thick} m thick leaves no hole in a ring of radius ${radius} m, which goes to the middle of the bar. Make thick less than ${+(2 * radius).toPrecision(3)}, or use drum(${+(radius + thick / 2).toPrecision(3)}, ${thick}) for a disc.`);
  sides = count("ring", "sides", sides, 3);
  around = count("ring", "around", around, 3);
  const profile = Array.from({ length: around }, (_, i): Flat => {
    const a = (2 * Math.PI * i) / around;
    return [radius + (thick / 2) * cos(a), (thick / 2) * sin(a)];
  });
  return made(op.lathe, profile.flat(), [sides, 1, profile.length]).smooth();
}

/** An outline without points that repeat, the first one at the end too. */
function once(who: string, given: readonly Flat[]): Flat[] {
  given.forEach((p, k) => (need(who, `x of point ${k + 1} of the outline`, p[0]), need(who, `y of point ${k + 1} of the outline`, p[1])));
  const same = (p: Flat, q: Flat) => p[0] === q[0] && p[1] === q[1];
  const points = given.filter((p, k) => !k || !same(p, given[k - 1]!));
  while (points.length > 1 && same(points[0]!, points.at(-1)!)) points.pop();
  return points;
}
/** The same, the way round that `prism` and `sweep` take. */
function facingFront(who: string, points: Flat[]): Flat[] {
  let area = 0;
  // From the first point, so that an outline far from the origin loses nothing.
  const [ox, oy] = points[0] ?? [0, 0];
  let long = 0;
  points.forEach(([x, y], k) => {
    const [u, v] = points[(k + 1) % points.length]!;
    area += (x - ox) * (v - oy) - (u - ox) * (y - oy);
    long = Math.max(long, Math.abs(x - ox), Math.abs(y - oy));
  });
  if (points.length < 3 || Math.abs(area) <= 1e-12 * long * long) throw new Error(`${who}: the outline has no area: ${points.length < 3 ? `it is ${points.length === 1 ? "one point" : "two points"}` : "its points lie on one line"}. Give at least 3 points, once around the edge.`);
  return area > 0 ? points : points.reverse();
}

/** How thick a tube is at a point: a radius, `[across, up]`, or `[across, above, below]`. */
export type Size = number | Flat | Point;
/** Ridges that run along a shape: `count` of them, `depth` of the valleys as a share of the radius, `sharp` for hair and beards,
 * where locks meet in a crease, and round for cloth. `wind` turns them around the shape, in degrees. A list of depths or turns is spread
 * from one end to the other. */
export interface Folds { count: number; depth: number | readonly number[]; sharp?: boolean; wind?: number | readonly number[] }

/** Folds for so many rings of `sides` points, for the kernel. */
function ridges(who: string, folds: Folds | undefined, rings: number, sides: number): { f: number[]; i: number[] } {
  if (!folds) return { f: [], i: [0, 0] };
  const { count: many, depth, sharp = false, wind = 0 } = folds;
  const n = count(who, "count of folds", many, 1);
  if (sides < n * 4) throw new Error(`${who}: ${n} folds need ${n * 4} points around, four for each, and there are ${sides}. Give it more points, or fewer folds.`);
  const along = (what: string, x: number | readonly number[], most: number) => {
    const list = typeof x === "number" ? [x] : x;
    if (!Array.isArray(list) || !list.length) throw new Error(`${who}: ${what} of the folds is ${JSON.stringify(x)}. Give one number, or a list from one end to the other: [0, 0.2].`);
    list.forEach((v) => need(who, `${what} of the folds`, v, -most));
    return Array.from({ length: rings }, (_, k) => {
      const [from, part] = spread(k, rings, list.length);
      return part ? list[from]! + (list[from + 1]! - list[from]!) * part : list[from]!;
    });
  };
  const deep = along("depth", depth, 0);
  const worst = Math.max(...deep);
  if (worst >= 1) throw new Error(`${who}: a depth of ${worst} would press the folds past the middle. It is a share of the radius: 0.1 is calm cloth, 0.3 a deep fold.`);
  return { f: [...deep, ...along("wind", wind, Infinity).map((d) => d / 360)], i: [n, sharp ? 1 : 0] };
}

const circle = (n: number) => Array.from({ length: n }, (_, i): Flat => [cos((2 * Math.PI * i) / n), sin((2 * Math.PI * i) / n)]);

/** A round tube along points. `radius` is one number, one for each point, or [across, up] pairs for a flatter one. A list of
 * three or more that is not as long as the points is spread evenly along them. With `[across, above, below]` it hangs, and above stays
 * above. `hollow` opens the far end, with a wall this thick. */
export function tube(path: readonly Point[], radius: Size | readonly Size[], sides = 12, options: { closed?: boolean; up?: Point; outline?: readonly Flat[]; smooth?: boolean | number; folds?: Folds; hollow?: number } = {}): Shape {
  if (path.length < 2) throw new Error("tube: the path needs at least 2 points.");
  path.forEach((p, k) => [0, 1, 2].forEach((a) => need("tube", `${"xyz"[a]} of point ${k + 1}`, p[a]!)));
  sides = count("tube", "sides", sides, 3);
  const { folds, hollow = 0 } = options;
  need("tube", "hollow", hollow, 0);
  if (hollow && options.closed) throw new Error("tube: a closed one has no end to open. Leave out hollow, or closed.");
  // Four points for each fold, so that every ridge and valley is there.
  if (folds && !options.outline) sides = Math.ceil(sides / (4 * folds.count)) * 4 * folds.count || sides;
  const flatPair = Array.isArray(radius) && radius.length === 2 && typeof radius[0] === "number" && path.length !== 2;
  const said = Array.isArray(radius) && !flatPair ? (radius as Size[]) : [radius as Size];
  if (!said.length) throw new Error("tube: the list of radii is empty. Give one number, or one for each point.");
  const three = (s: Size): Point => (typeof s === "number" ? [s, s, s] : s.length === 3 ? s : [s[0], s[1], s[1]]);
  const hangs = said.some((s) => Array.isArray(s) && s.length === 3);
  // Any other number of them than there are points is spread evenly from one end to the other.
  const sizes = path.map((_, k): Point => {
    const [from, part] = spread(k, path.length, said.length);
    if (!part) return three(said[from]!);
    const [a, b] = [three(said[from]!), three(said[from + 1]!)];
    return [a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part, a[2] + (b[2] - a[2]) * part];
  });
  if (options.smooth) {
    const { smooth, ...rest } = options;
    const steps = smooth === true ? 6 : smooth;
    // Where two points are one place, the curve would throw a thickness that differs between them far out.
    const long = path.reduce((sum, p, k) => sum + (k ? Math.hypot(...p.map((x, a) => x - path[k - 1]![a]!)) : 0), 0);
    const twice = path.findIndex((p, k) => k > 0 && Math.hypot(...p.map((x, a) => x - path[k - 1]![a]!)) < long * 2e-3 && sizes[k]!.some((x, a) => x !== sizes[k - 1]![a]!));
    if (twice > 0) throw new Error(`tube: points ${twice} and ${twice + 1} are in nearly the same place with different radii, which a smooth tube can't pass through. Leave one of them out, or move them apart.`);
    // The thickness goes along with the points.
    const both = curve(path.map((p, k) => [...p, ...sizes[k]!.slice(0, hangs ? 3 : 2)]), steps, { closed: rest.closed, by: 3 });
    return tube(both.map((p) => [p[0]!, p[1]!, p[2]!]), both.map((p) => p.slice(3).map((x) => Math.max(x, 0)) as unknown as Size), sides, rest);
  }
  const outline = options.outline ? facingFront("tube", once("tube", options.outline)) : circle(sides);
  const ridge = ridges("tube", folds, path.length, outline.length);
  const swept = made(
    op.sweep,
    [...(options.up ?? [0, 1, 0]), ...path.flat(), ...sizes.flat(), ...outline.flat(), hollow, ...ridge.f],
    [path.length, outline.length, options.closed ? 1 : 0, hangs ? 1 : 0, ...ridge.i],
  );
  return options.outline ? swept : roundish(swept, sides, folds);
}

/** A smooth curve through all the points, with `steps` pieces between two of them: for the path of a `tube`, and for the outline of
 * a `plate` or a `lathe`. (Catmull and Rom, 1974, with the spacing of Yuksel and others, 2011, which never loops.) */
export function curve<P extends readonly number[]>(points: readonly P[], steps = 6, { closed = false, by }: { closed?: boolean; by?: number } = {}): P[] {
  if (points.length < 2) throw new Error("curve: it needs at least 2 points.");
  need("curve", "steps", steps, 1);
  const n = points.length;
  const width = points[0]!.length;
  points.forEach((p, k) => {
    if (p.length !== width) throw new Error(`curve: point ${k + 1} has ${p.length} numbers and the first has ${width}.`);
    for (const x of p) need("curve", `a number of point ${k + 1}`, x);
  });
  // Past an open end, the curve goes on as it came.
  const at = (k: number): readonly number[] => {
    if (closed) return points[(k + n) % n]!;
    if (k < 0) return points[0]!.map((x, a) => 2 * x - points[1]![a]!);
    if (k >= n) return points[n - 1]!.map((x, a) => 2 * x - points[n - 2]![a]!);
    return points[k]!;
  };
  const apart = (p: readonly number[], q: readonly number[]) => Math.sqrt(Math.sqrt(p.slice(0, by).reduce((s, x, a) => s + (x - q[a]!) * (x - q[a]!), 0))) || 1e-9;
  const out: P[] = [];
  const last = closed ? n : n - 1;
  for (let k = 0; k < last; k++) {
    const [a, b, c, d] = [at(k - 1), at(k), at(k + 1), at(k + 2)];
    const t1 = apart(a, b);
    const t2 = t1 + apart(b, c);
    const t3 = t2 + apart(c, d);
    for (let s = 0; s < steps; s++) {
      const t = t1 + ((t2 - t1) * s) / steps;
      if (!s) {
        out.push([...b] as unknown as P);
        continue;
      }
      out.push(b.map((_, q) => {
        const blend = (x: number, y: number, from: number, to: number) => (x * (to - t) + y * (t - from)) / (to - from);
        const [ab, bc, cd] = [blend(a[q]!, b[q]!, 0, t1), blend(b[q]!, c[q]!, t1, t2), blend(c[q]!, d[q]!, t2, t3)];
        return blend(blend(ab, bc, 0, t2), blend(bc, cd, t1, t3), t1, t2);
      }) as unknown as P);
    }
  }
  if (!closed) out.push([...points[n - 1]!] as unknown as P);
  return out;
}

/** A straight round bar: between two points, or upright and centred when given a length. */
export function rod(length: number, radius: number, sides?: number): Shape;
export function rod(from: Point, to: Point, radius: number, sides?: number): Shape;
export function rod(a: number | Point, b: number | Point, c?: number, d?: number): Shape {
  if (typeof a === "number") return drum(b as number, a, c ?? 12);
  return tube([a, b as Point], c!, d ?? 12);
}

/** A flat outline seen from the front, given depth, centred on Z. */
export function plate(given: readonly Flat[], depth: number): Shape {
  if (given.length < 3) throw new Error("plate: the outline needs at least 3 points.");
  need("plate", "depth", depth, 0);
  const outline = once("plate", given);
  const { f, i } = call(op.crossing, outline.flat(), [outline.length]);
  if (i.length) {
    const n = outline.length;
    // By the numbers of the points as they were given.
    const nth = (k: number) => given.indexOf(outline[k % n]!) + 1;
    const side = (k: number) => [nth(k), nth(k + 1)].sort((a, b) => (Math.abs(a - b) === 1 ? a - b : b - a)).join(" to ");
    throw new Error(`plate: the outline crosses itself near (${[...f].map((x) => +x.toPrecision(3)).join(", ")}): the side from point ${side(i[0]!)} and the one from ${side(i[1]!)}. Give the points in order, once around the edge. For two forms that overlap, use join(plate(a, depth), plate(b, depth)).`);
  }
  return slab(facingFront("plate", outline), depth);
}
/** The same for an outline that is known to be good. */
export const slab = (outline: readonly Flat[], depth: number): Shape => made(op.prism, [depth, ...outline.flat()], [outline.length]);

/** Half an outline, up its right side, with its mirror image down the left. */
export const mirrored = (half: readonly Flat[]): Flat[] => [
  ...half,
  ...half.filter(([x]) => x !== 0).map(([x, y]): Flat => [-x, y]).reverse(),
];

/** A star seen from the front. */
export function star(points: number, radius: number, inner: number, depth: number): Shape {
  return plate(
    Array.from({ length: points * 2 }, (_, i): Flat => {
      const a = (Math.PI * i) / points;
      const r = i % 2 ? inner : radius;
      return [r * sin(a), r * cos(a)];
    }),
    depth,
  );
}

/** A skin over rings of points, each ring the same length, counter-clockwise from above when they go up. */
export function loft(rings: readonly (readonly Point[])[], options: { closed?: boolean; open?: boolean; colors?: Bands; folds?: Folds } = {}): Shape {
  const n = rings[0]?.length ?? 0;
  if (rings.length < 2 || n < 3) throw new Error("loft: give it at least 2 rings of 3 points.");
  rings.forEach((r, k) => r.forEach((p, i) => [0, 1, 2].forEach((a) => need("loft", `${"xyz"[a]} of point ${i + 1} of ring ${k + 1}`, p[a]!))));
  const odd = rings.findIndex((r) => r.length !== n);
  if (odd >= 0) throw new Error(`loft: ring ${odd + 1} has ${rings[odd]!.length} points and the first has ${n}. They must match.`);
  const cap = options.open ? 0 : 1;
  const ridge = ridges("loft", options.folds, rings.length, n);
  return bands("loft", roundish(made(op.loft, [...rings.flat(2), ...ridge.f], [n, rings.length, options.closed ? 1 : 0, cap, cap, ...ridge.i]), n, options.folds), rings.map((r) => r.every((p) => distance(p, r[0]!) <= 1e-12)), n, options.colors, options.closed);
}

/** A ball of even triangles, for rocks and gems: 20 of them, with every edge cut in `split`. 0 and 1 both leave the 20 whole. */
export const rock = (radius: number, split = 4) => made(op.ico, [need("rock", "radius", radius, 0)], [Math.min(Math.max(Math.round(need("rock", "split", split, 0)), 1), 60)]);

export const distance = (a: Point, b: Point) => Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);

/** Points and faces of your own. Faces list their points counter-clockwise from outside. */
export function mesh(points: readonly Point[], faces: readonly (readonly number[])[]): Shape {
  points.forEach((p, k) => [0, 1, 2].forEach((a) => need("mesh", `${"xyz"[a]} of point ${k}`, p[a]!)));
  const starts = new Int32Array(faces.length + 1);
  faces.forEach((f, i) => {
    if (f.length < 3) throw new Error(`mesh: face ${i} has ${f.length} points. It needs at least 3.`);
    for (const v of f) if (!(Number.isInteger(v) && v >= 0 && v < points.length)) throw new Error(`mesh: face ${i} uses point ${v}, but there are ${points.length}, counted from 0.`);
    starts[i + 1] = starts[i]! + f.length;
  });
  return new Shape({ co: Float64Array.from(points.flat()), starts, corners: Int32Array.from(faces.flat()), layers: [] });
}

/** Repeatable chance: the same seed gives the same numbers. Call the result for the next one: `r()` is 0 to 1, `r(3)` is 0 to 3 and
 * `r(-20, 20)` lies between the two. */
export function random(seed: number): (from?: number, to?: number) => number {
  let s = seed | 0;
  return (...range: (number | undefined)[]) => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const x = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    const [from, to] = range;
    // map() hands over three things, and Array.from() nothing and a number: neither is a range.
    if (range.length > 2 || from === undefined) return x;
    const [low, high] = to === undefined ? [0, from] : [from, to];
    if (!Number.isFinite(low) || !Number.isFinite(high)) throw new Error(`random: ${low} to ${high} is no range. Write r(-20, 20).`);
    return low + (high - low) * x;
  };
}

/** The light of every stored value of a pixel. */
const LIGHT = Array.from({ length: 256 }, (_, k) => (k / 255 <= 0.04045 ? k / 255 / 12.92 : pow((k / 255 + 0.055) / 1.055, 2.4)));
/** The darkest colours change fastest: the first fiftieth of the light, in as many steps. */
const DARK = Uint8Array.from({ length: 4097 }, (_, k) => Math.round(255 * (k / 204800 <= 0.0031308 ? (k / 204800) * 12.92 : 1.055 * pow(k / 204800, 1 / 2.4) - 0.055)));
const STORED = Uint8Array.from({ length: 4097 }, (_, k) => Math.round(255 * (k / 4096 <= 0.0031308 ? (k / 4096) * 12.92 : 1.055 * pow(k / 4096, 1 / 2.4) - 0.055)));
const HERE = new Set(["color", "normal", "edge", "hollow", "open", "along", "rough", "metal", "material"]);
/** What of `here`, its second argument, a function can ask for, by its own text. In doubt it is all of it. */
export function askedOf(f: (...x: never[]) => unknown): ReadonlySet<string> {
  const text = Function.prototype.toString.call(f);
  if (f.length > 2 || /\barguments\b|\beval\b|\.\.\.|\[native code\]|\\u/.test(text)) return HERE;
  const [open, arrow] = [text.indexOf("("), text.indexOf("=>")];
  // `p => …`
  if (arrow >= 0 && (open < 0 || arrow < open)) return new Set();
  const commas: number[] = [];
  for (let k = open + 1, deep = 0; k < text.length; k++) {
    const c = text[k]!;
    if (`"'\`/=`.includes(c)) return HERE;
    if ("([{".includes(c)) deep++;
    else if (c === "," && !deep) commas.push(k);
    else if (")]}".includes(c) && --deep < 0) {
      if (!commas.length) return new Set();
      const second = text.slice(commas[0]! + 1, commas[1] ?? k).trim();
      // `(p, { edge, open: o }) => …`
      const picked = /^\{([\w$\s:,]*)\}$/.exec(second)?.[1]!.split(",").map((part) => part.split(":")[0]!.trim()).filter(Boolean);
      if (picked) return new Set(picked);
      if (!/^[A-Za-z_$][\w$]*$/.test(second)) return HERE;
      // Every time it is named after that, one thing must be taken from it.
      const found = new Set<string>();
      for (const part of text.slice(k + 1).split(new RegExp(`(?<![\\w$])${second.replaceAll("$", "\\$")}(?![\\w$])`)).slice(1)) {
        const name = /^\s*\??\.\s*([A-Za-z]+)(?![\w$])/.exec(part)?.[1];
        if (!name || !HERE.has(name)) return HERE;
        found.add(name);
      }
      return found;
    }
  }
  return HERE;
}

/** From 0 to 1 as a byte, in steps of a fiftieth, which nobody sees and which pack to half the size. */
const fiftieth = (x: number): number => Math.round(Math.min(Math.max(Math.round(x * 50) / 50, 0), 1) * 255);
const wrapped = (x: number, n: number): number => Math.min(Math.floor((x - Math.floor(x)) * n), n - 1);
const pixelAt = (p: Pixels, u: number, v: number): number => (wrapped(1 - v, p.height) * p.width + wrapped(u, p.width)) * 4;
/** How high a picture of bumps stands at a place, between its pixels. */
function heightAt({ size, high }: { size: number; high: Float32Array }, u: number, v: number): number {
  const [x, y] = [u * size - 0.5, (1 - v) * size - 0.5];
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const there = (i: number, j: number) => high[Math.min(Math.max(j, 0), size - 1) * size + Math.min(Math.max(i, 0), size - 1)]!;
  const above = there(i, j) + (there(i + 1, j) - there(i, j)) * (x - i);
  return above + (there(i, j + 1) + (there(i + 1, j + 1) - there(i, j + 1)) * (x - i) - above) * (y - j);
}

type Pictures = { image?: Pixels | undefined; finish?: Pixels | undefined; shine?: Pixels | undefined; bumps?: { size: number; high: Float32Array } | undefined };
/** Where the numbers of a place have what was asked for, or -1. */
interface Spots { NORMAL: number; COLORS: number; EDGE: number; OLD: number; OPEN: number }
const NOWHERE: Point = [0, 0, 0];
const UP: Point = [0, 1, 0];
/** The long way of the piece that each face belongs to: that in which its points lie furthest apart, or up where no way is clearly longer. */
function longways({ co, starts, corners }: Mesh): Point[] {
  const own = Int32Array.from({ length: co.length / 3 }, (_, v) => v);
  const root = (v: number): number => {
    while (own[v] !== v) v = own[v] = own[own[v]!]!;
    return v;
  };
  for (let f = 0; f + 1 < starts.length; f++) for (let c = starts[f]! + 1; c < starts[f + 1]!; c++) own[root(corners[c]!)] = root(corners[starts[f]!]!);
  // How many points each piece has, their sum, and the sums of their products.
  const sums = new Map<number, number[]>();
  for (let v = 0; v * 3 < co.length; v++) {
    const s = sums.get(root(v)) ?? new Array<number>(10).fill(0);
    sums.set(root(v), s);
    const [x, y, z] = [co[v * 3]!, co[v * 3 + 1]!, co[v * 3 + 2]!];
    [1, x, y, z, x * x, y * y, z * z, x * y, y * z, x * z].forEach((a, k) => (s[k]! += a));
  }
  const ways = new Map<number, Point>();
  for (const [piece, [n, x, y, z, xx, yy, zz, xy, yz, xz]] of sums as Map<number, [number, number, number, number, number, number, number, number, number, number]>) {
    const [a, b, c, d, e, f] = [xx - (x * x) / n, yy - (y * y) / n, zz - (z * z) / n, xy - (x * y) / n, yz - (y * z) / n, xz - (x * z) / n];
    const times = ([p, q, r]: Point): Point => [a * p + d * q + f * r, d * p + b * q + e * r, f * p + e * q + c * r];
    // The largest of the three grows fastest.
    let way: Point = a > b && a > c ? [1, 0.1, 0.1] : b > c ? [0.1, 1, 0.1] : [0.1, 0.1, 1];
    let much = 0;
    for (let k = 0; k < 24; k++) {
      const to = times(way);
      much = Math.hypot(...to);
      if (!much) break;
      way = [to[0] / much, to[1] / much, to[2] / much];
    }
    // Twice as far spread as the two others together is a third longer than wide.
    ways.set(piece, much > (a + b + c - much) * 0.9 ? way : UP);
  }
  return Array.from({ length: starts.length - 1 }, (_, f) => ways.get(root(corners[starts[f]!]!))!);
}
/** The pixels that a script paints, and what it made of each. A class of its own, so that what the computer learns about its functions
 * from one paint holds for the next. */
class Painted {
  /** What the script makes of one place: colour, glow, rough, metal and raised. */
  readonly made = new Float64Array(9);
  readonly inks: Float32Array;
  readonly tones: Uint8Array;
  readonly finishes: Uint8Array;
  readonly glows: Uint8Array;
  readonly high: Float32Array;
  /** The face that is asked about, and the long way of the piece of each face, if that is asked for. */
  face = 0;
  ways: readonly Point[] | undefined;
  rougher: boolean;
  glowing: boolean;
  bumpy: boolean;
  /** The material and its pictures that the last place had, and the last colour that was a word. */
  #of = -1;
  #m: Material = materials[0]!;
  #had: Pictures = {};
  #full: [number, number, number] = [1, 1, 1];
  #word = "";
  #ink: readonly number[] = NOWHERE;
  readonly #bright: number;
  readonly #old: Map<number, Pictures>;
  readonly #base: Map<number, [number, number, number]>;
  readonly #at: Spots;
  readonly #tint: readonly number[];
  readonly #f: (p: Point, here: Here) => Ink;
  readonly #alone: boolean;
  constructor(n: number, has: { rougher: boolean; glowing: boolean; bumpy: boolean }, bright: number, old: Map<number, Pictures>, base: Map<number, [number, number, number]>, at: Spots, tint: readonly number[], f: (p: Point, here: Here) => Ink, alone: boolean) {
    this.inks = new Float32Array(n * 3);
    this.tones = new Uint8Array(n * 3);
    this.finishes = new Uint8Array(n * 3).fill(255);
    this.glows = new Uint8Array(n * 3);
    this.high = new Float32Array(n);
    ({ rougher: this.rougher, glowing: this.glowing, bumpy: this.bumpy } = has);
    this.#bright = bright;
    this.#old = old;
    this.#base = base;
    this.#at = at;
    this.#tint = tint;
    this.#f = f;
    this.#alone = alone;
  }
  #on(of: number): void {
    this.#of = of;
    this.#m = materials[of]!;
    this.#had = this.#old.get(of)!;
    this.#full = this.#base.get(of)!;
  }
  /** Asks the script about a place, whose numbers start at `at`. */
  ink(under: Float64Array, at: number, of: number): void {
    if (of !== this.#of) this.#on(of);
    const m = this.#m;
    const { image, finish, shine, bumps } = this.#had;
    const { NORMAL, COLORS, EDGE, OLD, OPEN } = this.#at;
    const made = this.made;
    let red = COLORS < 0 ? this.#tint[0]! : under[at + COLORS]!;
    let green = COLORS < 0 ? this.#tint[1]! : under[at + COLORS + 1]!;
    let blue = COLORS < 0 ? this.#tint[2]! : under[at + COLORS + 2]!;
    let gr = m.glow[0], gg = m.glow[1], gb = m.glow[2];
    let { rough, metal } = m;
    let raised = 0;
    if (OLD >= 0) {
      const [u, v] = [under[at + OLD]!, under[at + OLD + 1]!];
      if (image) {
        const o = pixelAt(image, u, v);
        red *= LIGHT[image.rgba[o]!]!;
        green *= LIGHT[image.rgba[o + 1]!]!;
        blue *= LIGHT[image.rgba[o + 2]!]!;
      }
      if (finish) {
        const o = pixelAt(finish, u, v);
        rough = (rough * finish.rgba[o + 1]!) / 255;
        metal = (metal * finish.rgba[o + 2]!) / 255;
      }
      if (shine) {
        const o = pixelAt(shine, u, v);
        gr *= LIGHT[shine.rgba[o]!]!;
        gg *= LIGHT[shine.rgba[o + 1]!]!;
        gb *= LIGHT[shine.rgba[o + 2]!]!;
      }
      if (bumps) raised = heightAt(bumps, u, v);
    }
    const p: Point = [under[at]!, under[at + 1]!, under[at + 2]!];
    const picked = this.#alone
      ? (this.#f as (p: Point) => Ink)(p)
      : this.#f(p, {
          color: [red, green, blue], normal: NORMAL < 0 ? NOWHERE : [under[at + NORMAL]!, under[at + NORMAL + 1]!, under[at + NORMAL + 2]!],
          edge: EDGE < 0 ? 0 : under[at + EDGE]!, hollow: EDGE < 0 ? 0 : under[at + EDGE + 1]!, open: OPEN < 0 ? 1 : under[at + OPEN]!, along: this.ways?.[this.face] ?? UP, rough, metal, material: m,
        });
    let color: Color | undefined | void;
    if (typeof picked === "object" && !Array.isArray(picked)) {
      const ink = picked as Exclude<Ink, Color | undefined | void>;
      color = ink.color;
      if (ink.rough !== undefined || ink.metal !== undefined) this.rougher = true;
      rough = ink.rough ?? rough;
      metal = ink.metal ?? metal;
      if (ink.bump) {
        raised += ink.bump;
        this.bumpy = true;
      }
      if (ink.glow) {
        const glow = linear(ink.glow);
        gr = glow[0] * this.#bright;
        gg = glow[1] * this.#bright;
        gb = glow[2] * this.#bright;
        this.glowing = true;
      }
    } else color = picked as Color | undefined | void;
    if (color) {
      if (color !== this.#word) {
        this.#ink = linear(color);
        // A list can be filled anew by the script, and a word never.
        this.#word = typeof color === "string" ? color : "";
      }
      red = this.#ink[0]!;
      green = this.#ink[1]!;
      blue = this.#ink[2]!;
    }
    made[0] = red;
    made[1] = green;
    made[2] = blue;
    made[3] = gr;
    made[4] = gg;
    made[5] = gb;
    made[6] = rough;
    made[7] = metal;
    made[8] = raised;
  }
  first(k: number, under: Float64Array, at: number, of: number): void {
    this.ink(under, at, of);
    this.high[k] = this.made[8]!;
    this.keep(k, of, this.made);
  }
  keep(k: number, of: number, made: Float64Array): void {
    if (of !== this.#of) this.#on(of);
    const full = this.#full;
    const o = k * 3;
    for (let q = 0; q < 3; q++) {
      const c = Math.min(Math.max(made[q]!, 0), 1);
      this.inks[o + q] = c;
      this.tones[o + q] = stored(this.inks[o + q]!);
      if (c > full[q]!) full[q] = c;
      const glow = made[3 + q]!;
      if (glow) this.glows[o + q] = stored(glow / this.#bright);
      else this.glows[o + q] = 0;
    }
    this.finishes[o + 1] = fiftieth(made[6]!);
    this.finishes[o + 2] = fiftieth(made[7]!);
  }
}

/** Light as a stored value. */
const stored = (x: number): number => (x >= 1 ? 255 : x <= 0 ? 0 : x < 0.02 ? DARK[Math.round(x * 204800)]! : STORED[Math.round(x * 4096)]!);

/** The nearest of the 32 steps that a colour had on old consoles, as light. */
export const stepped = (x: number): number => LIGHT[Math.round((Math.round((stored(Math.min(x, 1)) * 31) / 255) * 255) / 31)]!;

/** Between two colours: 0 is all `a`, 1 is all `b`. */
export function mix(a: Color, b: Color, amount: number): Mixed {
  const [from, to] = [linear(a), linear(b)];
  const t = Math.min(Math.max(amount, 0), 1);
  return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t];
}

/** A number from 0 to 1 for each corner of a grid. */
function grain(x: number, y: number, z: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683) ^ Math.imul(seed + 1, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  h = Math.imul(h ^ (h >>> 16), 1540483477);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** The last cell of the grid that each kind of noise was in, for the next place is mostly in the same one: its size and seed, then for each of
 * its three parts which cell, and four corners by y and z, each followed by how much more the one beside it along x has. */
interface Cloud { size: number; seed: number; cells: Float64Array; corners: Float64Array }
const clouds: Cloud[] = [];
let oldest = 0;
function cloudOf(size: number, seed: number): Cloud {
  for (let k = 0; k < clouds.length; k++) if (clouds[k]!.size === size && clouds[k]!.seed === seed) return clouds[k]!;
  const made = { size: need("noise", "size", size, 1e-9), seed, cells: new Float64Array(9).fill(NaN), corners: new Float64Array(24) };
  clouds[oldest] = made;
  oldest = (oldest + 1) % 16;
  return made;
}
function entered(c: Cloud, part: number, i: number, j: number, l: number): void {
  c.cells[part * 3] = i;
  c.cells[part * 3 + 1] = j;
  c.cells[part * 3 + 2] = l;
  for (let q = 0; q < 4; q++) {
    const [y, z] = [j + (q & 1), l + (q >> 1)];
    const here = grain(i, y, z, c.seed);
    c.corners[part * 8 + q * 2] = here;
    c.corners[part * 8 + q * 2 + 1] = grain(i + 1, y, z, c.seed) - here;
  }
}

/** Cloudy chance, from 0 to 1, in blotches about `size` metres across. `[x, y * 0.1, z]` as the place stretches it into grain. */
export function noise(p: Point, size = 0.1, seed = 0): number {
  const cloud = cloudOf(size, seed);
  const { cells, corners } = cloud;
  let scale = 1 / size;
  let sum = 0;
  let part = 1;
  for (let k = 0; k < 3; k++) {
    const x = p[0] * scale + k * 17.3;
    const y = p[1] * scale + k * 9.1;
    const z = p[2] * scale + k * 5.7;
    const i = Math.floor(x);
    const j = Math.floor(y);
    const l = Math.floor(z);
    if (i !== cells[k * 3] || j !== cells[k * 3 + 1] || l !== cells[k * 3 + 2]) entered(cloud, k, i, j, l);
    const fx = ease(x - i);
    const fy = ease(y - j);
    const fz = ease(z - l);
    const o = k * 8;
    const e = corners[o]! + corners[o + 1]! * fx;
    const f = corners[o + 2]! + corners[o + 3]! * fx;
    const g = corners[o + 4]! + corners[o + 5]! * fx;
    const h = corners[o + 6]! + corners[o + 7]! * fx;
    const near = e + (f - e) * fy;
    sum += (near + (g + (h - g) * fy - near) * fz) * part;
    part /= 2;
    scale *= 2.03;
  }
  // Averages crowd the middle. This spreads them out again.
  const t = Math.min(Math.max((sum / 1.75 - 0.5) * 1.6 + 0.5, 0), 1);
  return t * t * (3 - 2 * t);
}
