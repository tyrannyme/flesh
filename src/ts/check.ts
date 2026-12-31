import { NAMES } from "./person.ts";
import { between, gaps, standApart } from "./gaps.ts";
import { cardNotes } from "./cards.ts";
import { heapIdea } from "./heap.ts";
import { piercing } from "./pierce.ts";
import { call, COLOR, MATERIAL, OBJECT, op, UV, type Mesh, type Reply } from "./kernel.ts";
import type { Part } from "./glb.ts";
import { sampling, type Moving } from "./motion.ts";
import { pixelsOf, wrapping } from "./png.ts";
import { handsIn } from "./hand.ts";
import { hanging, pace, sliding } from "./slide.ts";
import { NOWHERE, placed, times, type Matrix } from "./rig.ts";
import { carried, cutOut, distance, form, join, materials, type Material, type Point, Shape } from "./shape.ts";

export const flat = (parts: Part[], above = ""): { name: string; shape: Shape }[] =>
  parts.flatMap((p) => [...(p.shape ? [{ name: above + p.name, shape: p.shape }] : []), ...flat(p.parts, `${above}${p.name}.`)]);
/** The same without the lines around them, to measure and judge. */
const forms = (parts: Part[]) => flat(parts).flatMap(({ name, shape }) => (form(shape) ? [{ name, shape: form(shape)! }] : []));

/** The named places of a model: what has a name and a place, and nothing in it. `bones` are the paths of what is no such place.
 * A finished figure of stiff parts keeps no list of its bones: there the names of `person` tell, once one of them is Hips. */
export const sockets = (parts: Part[], bones: readonly string[] = []): { name: string; at: Point }[] =>
  places(parts, named(parts, "Hips") ? [...bones, ...NAMES] : bones, "", NOWHERE);
const named = (parts: Part[], name: string): boolean => parts.some((p) => p.name === name || named(p.parts, name));
const places = (parts: Part[], bones: readonly string[], above: string, stands: Matrix): { name: string; at: Point }[] =>
  parts.flatMap((p) => {
    const path = above + p.name;
    const here = times(stands, placed(p.place ?? {}));
    if (p.parts.length) return places(p.parts, bones, `${path}.`, here);
    return p.shape || bones.includes(path) || bones.includes(p.name) ? [] : [{ name: p.name, at: [here[3]!, here[7]!, here[11]!] as const }];
  });

/** Games find sockets by node name, even inside a group. A kit has just one list of names. */
function socketNotes(parts: Part[], motion?: Moving): string[] {
  const seen = new Map<string, string>();
  const notes: string[] = [];
  const joints = new Set(motion?.skeletons.flatMap((s) => s.bones));
  const bones = new Set(motion && [...motion.went.keys()].filter((s) => s.startsWith("\0")).map((s) => s.slice(1)));
  function visit(list: Part[], above: string, parent?: Part, turned?: string) {
    for (const p of list) {
      const path = above + p.name;
      const scale = p.place?.scale;
      if (/^socket(?:_|$)/i.test(p.name)) {
        const first = seen.get(p.name);
        // The second look, in the rig, adds bones and the actual parent chosen by .follow().
        if (!motion || bones.has(p.name.replace(/ mesh$/, ""))) {
          if (p.shape) notes.push(`${path} is a shape, but games read a name that begins with socket as an empty place to put things. Call it something else, such as holder.`);
          else if (!/^socket_[a-z][a-z0-9]*(?:_[a-z0-9]+)*(?:_[FB]?[LR])?$/.test(p.name))
            notes.push(`${path} needs a socket name in small letters. Begin with socket_ and a letter. Put the side last, as in socket_steam_L or socket_pipe_2_FR.`);
          else if (first) {
            const stem = p.name.replace(/_[FB]?[LR]$/, "");
            notes.push(`${path} repeats the name of ${first}. Give each socket its own name in the whole file, as in ${stem}_1 and ${stem}_2.`);
          }
          if (!first) seen.set(p.name, path);
        }
        if (scale?.some((x) => x < 0)) notes.push(`${path} is mirrored. Use socket([x, y, z], [0, 0, -1]) to face backwards instead.`);
        else if (scale?.some((x) => Math.abs(x - 1) >= 1e-5)) notes.push(`${path} needs scale 1. Set its scale to [1, 1, 1].`);
        if (turned) notes.push(`${path} hangs on the transformed part ${turned}. Leave off .follow() or hang it on a bone that bends a shape.`);
      }
      if (!p.parts.length) continue;
      // A joint or a plain translation is a hinge. A rotated or scaled node below it still matters.
      const hinge = joints.has(path) || p.name.endsWith("_joint") || parent?.name === p.name + "_joint";
      const transformed = (p.place?.turn && p.place.turn[3] !== 1) || scale?.some((x) => x !== 1);
      const moved = transformed && placed(p.place!).some((x, k) => Math.abs(x - NOWHERE[k]!) > 1e-5);
      visit(p.parts, path + ".", p, hinge || !transformed ? undefined : moved ? path : turned);
    }
  }
  visit(parts, "");
  return notes;
}

/** Judge a cutout by the alpha that reaches the file, including the glass factor. A glass pane can be clear everywhere. */
function cutoutNotes(m: Material, part: string): string[] {
  const blend = m.glass || m.pane;
  if (!blend && !(m.cut && m.name.startsWith("CatKit cards"))) return [];
  const name = `"${m.name || m.image?.name || "Glass"}" in ${part}`;
  const pixels = m.image && pixelsOf(m.image.png);
  const notes: string[] = [];
  if (!blend && !m.double) notes.push(`The card ${name} vanishes from behind. Set double: true in material().`);
  let hidden = 0, hard = 0;
  const total = pixels ? pixels.width * pixels.height : 1;
  if (pixels?.each === 4) {
    const factor = Math.fround(1 - m.glass);
    for (let i = 3; i < pixels.data.length; i += 4) {
      const alpha = (pixels.data[i]! / 255) * factor;
      if (alpha < 0.5) hidden++;
      if (alpha <= 0.1 || alpha >= 0.9) hard++;
    }
  }
  if (blend) {
    if (hidden >= total * 0.05 && hard >= total * 0.9 && hidden < total)
      notes.push(`The picture ${name} cuts out shapes but blends like glass, so one card can hide another. Leave off .glass() and set cut: true in material().`);
  } else if (hidden === total) notes.push(`The card ${name} is invisible. Give its picture some opaque pixels.`);
  else if (!hidden) notes.push(`The card ${name} has no holes. Give its picture clear pixels around the shape, or leave out cut: true.`);
  return notes;
}

/** A length people can read, to the millimetre or finer on something small. */
export const metres = (x: number, size = 1): string => {
  const digits = size < 0.02 ? 4 : size < 10 ? 3 : 2;
  return String(+x.toFixed(digits));
};

export interface Report {
  size: readonly [number, number, number];
  parts: { name: string; size: readonly [number, number, number]; low: number; high: number; triangles: number; pieces: number; closed: boolean; materials: string[]; origin: Point }[];
  /** What is probably not meant, in plain words. */
  notes: string[];
  /** What would make it better. */
  ideas: string[];
}

/** The pieces of a kit: its parts, each with all it holds, when they stand apart from each other. Nothing for a model whose parts
 * meet. */
export function kitOf(parts: Part[]): Part[] | undefined {
  // A finished file may have parts with nothing in them.
  const full = parts.filter((p) => forms([p]).length);
  if (full.length < 2) return undefined;
  const each = full.map((p) => {
    const all = forms([p]).map((q) => q.shape.bounds);
    const far = (end: "low" | "high", pick: (...x: number[]) => number) => [0, 1, 2].map((a) => pick(...all.map((b) => b[end][a]!))) as unknown as Point;
    return { low: far("low", Math.min), high: far("high", Math.max) };
  });
  const big = Math.max(...[0, 1, 2].map((a) => Math.max(...each.map((b) => b.high[a]!)) - Math.min(...each.map((b) => b.low[a]!))));
  return standApart(each, big * 0.002) ? full : undefined;
}

/** Each part occupies a consecutive run of faces in the joined mesh. */
function faceNames(all: { name: string; shape: Shape }[]) {
  const ends: number[] = [];
  for (const { shape } of all) ends.push((ends.at(-1) ?? 0) + shape.mesh.starts.length - 1);
  const part = (face: number) => {
    let low = 0, high = ends.length;
    while (low < high) {
      const mid = (high + low) >>> 1;
      if (face < ends[mid]!) high = mid;
      else low = mid + 1;
    }
    return all[low]!.name;
  };
  return { ends, part };
}

/** What nobody means: pieces in the air, two surfaces in one place, faces that look inward. */
function faults(all: { name: string; shape: Shape }[], n: (x: number) => string, seen = new Set<string>()): string[] {
  const { mesh } = join(...all.map((p) => p.shape));
  const { part, ends } = faceNames(all);
  // Rest geometry only. Splits along a material seam still belong to the same shell.
  const data = new Float64Array((mesh.starts.length - 1) * 2);
  const made = mesh.layers.find((l) => l.id === MATERIAL)?.data;
  let f = 0, vertices = 0;
  for (const [i, end] of ends.entries()) {
    vertices += all[i]!.shape.mesh.co.length / 3;
    for (; f < end; f++) {
      data[f * 2] = vertices;
      data[f * 2 + 1] = materials[made?.[f] ?? 0]!.double ? 1 : 0;
    }
  }
  const r = call(op.judge, [], [], [{ ...mesh, layers: [{ id: OBJECT, on: 1, width: 2, mixes: false, data }] }]);
  const spot = () => [r.num(), r.num(), r.num()] as const;
  const place = (p: readonly number[]) => p.map((x) => +x.toFixed(3)).join(", ");
  const loose = r.int();
  const said: string[] = [];
  const more = (list: string[], one: string, many: string) => said.push(...list.slice(0, 4), ...(list.length > 4 ? [list.length > 5 ? `${list.length - 4} more ${many}.` : `1 more ${one}.`] : []));

  const air: string[] = [];
  for (let k = 0; k < loose; k++) {
    const [pieces, of, near] = [r.int(), part(r.int()), r.int()];
    const [gap, at] = [r.num(), spot()];
    const above = r.num();
    const [low, high] = [spot(), spot()];
    const middle = place(low.map((l, a) => (l + high[a]!) / 2));
    const rest = near < 0 ? "" : ` The nearest is ${part(near) === of ? "the rest of it" : part(near)}, ${n(gap)} away at ${place(at)}.`;
    const what = pieces === 1 ? `A piece of ${of}` : `A group of ${pieces} pieces including part of ${of}`;
    air.push(`${what} around ${middle} hangs in the air, ${n(above)} above the ground.${rest} ${near >= 0 && gap < above ? "Make them meet." : `Lower it with .down(${metres(above, above)}) or join it to a support.`}`);
  }
  more(air, "group hangs in the air", "groups hang in the air");

  const pairs = flush(all, mesh);
  for (const p of pairs) seen.add(pair(p));
  more(
    pairs.filter((p) => p.points >= 3 || p.a !== p.b || !onEye(all.find((o) => o.name === p.a)!.shape, p.at)).map((p) => `${oneplane(p)}, which flickers in a game. ${apartBy(p)}`),
    "pair lies in one plane",
    "pairs lie in one plane",
  );

  const inward: string[] = [];
  const objects = all.filter(({ shape }) => shape.mesh.corners.length);
  for (let k = r.int(); k > 0; k--) {
    const [name, faces, reversed, closed, both] = [objects[r.int()]!.name, r.int(), r.int(), r.int(), r.int()];
    const at = place(spot());
    r.num(); // size of the shell
    if (both) continue;
    if (closed && faces === reversed)
      inward.push(`A piece of ${name} is inside out at ${at}. A game shows holes. Reverse each face in mesh() so its points run counter-clockwise from outside.`);
    else inward.push(`${reversed} of ${faces} faces in a piece of ${name} look the other way than those beside them, such as at ${at}. List their points counter-clockwise from outside.`);
  }
  more(inward, "piece has faces that look the wrong way", "pieces have faces that look the wrong way");
  return said;
}

/** Whether a place is on the ball of an eye. */
function onEye({ mesh: { co, layers } }: Shape, at: readonly number[]): boolean {
  const marks = layers.find((l) => carried(l.id)?.kind === "eye")?.data ?? [];
  const spots: { [mark: number]: Point[] } = { 1: [], 2: [] };
  marks.forEach((m, p) => spots[m]?.push([co[p * 3]!, co[p * 3 + 1]!, co[p * 3 + 2]!]));
  return spots[1]!.some((back) => {
    const front = spots[2]!.reduce((a, b) => (distance(b, back) < distance(a, back) ? b : a));
    const middle = back.map((x, a) => (x + front[a]!) / 2) as unknown as Point;
    return distance(middle, at as Point) < distance(front, back) * 0.56;
  });
}

/** Two parts, or two pieces of one, that share a plane where it shows, in two colours. */
interface Flush { a: string; b: string; points: number; area: number; most: number; at: readonly number[]; lean: number; half: number; gap: number; sizes: number[][] }

const pair = (p: Flush) => `${p.a}\n${p.b}`;
const piecesOf = (p: Flush) => p.a !== p.b ? `${p.a} and ${p.b}` :
  `Two pieces of ${p.a} (${p.sizes.map((size) => size.map((x) => metres(x, Math.max(...size))).join(" × ") + " m").join(" and ")})`;

/** Which two lie in one plane, how nearly, and where. */
function oneplane(p: Flush): string {
  const gap = p.gap < 1e-5 ? "" : `${+(p.gap * 1000).toFixed(2)} mm`;
  const angle = p.lean < 0.01 ? "" : `${+p.lean.toFixed(2)}°`;
  const apart = [gap, angle].filter(Boolean).join(" and ");
  return `${piecesOf(p)} ${apart ? `lie nearly in one plane, ${apart} apart,` : "lie in one plane"} in two colours or materials at ${p.at.map((x) => +x.toFixed(3)).join(", ")}`;
}
/** How far to move one of them. */
function apartBy(p: Flush): string {
  const by = Math.max(p.half / 400, 0.0005);
  return `Move one ${+by.toFixed(by < 0.01 ? 4 : 3)} m or more in or out${p.lean < 0.5 ? "" : ", or let it end steeper there: a stroke of ink sinks its ends in"}.`;
}

/** Every two parts that flicker against each other, the worst first. The kernel's rule is that of CatKit's checks. */
function flush(all: { name: string; shape: Shape }[], mesh: Mesh): Flush[] {
  const used = new Set(mesh.layers.find((l) => l.id === MATERIAL)?.data ?? [0]);
  const pictures = [...new Set([...used].flatMap((k) => materials[k]!.image ?? []))];
  const image = new Map(pictures.map((t, i) => [t, i]));
  const tints: number[] = [];
  const head = [all.length];
  for (const { shape } of all) head.push(shape.mesh.co.length / 3, shape.mesh.starts.length - 1, shape.mesh.layers.some((l) => l.id === COLOR) ? 1 : 0);
  head.push(materials.length);
  materials.forEach((m, k) => {
    head.push(m.glass > 0 || m.pane ? 1 : 0, m.image && used.has(k) ? image.get(m.image)! : -1);
    tints.push(...m.base);
  });
  head.push(pictures.length);
  const ask = (drawn: Int32Array[]) => {
    const ints = new Int32Array(drawn.reduce((sum, d) => sum + d.length, head.length));
    ints.set(head);
    drawn.reduce((at, d) => (ints.set(d, at), at + d.length), head.length);
    return call(op.flush, tints, ints, [mesh]);
  };
  const found = (r: Reply) => {
    const half = r.num();
    const pairs = new Map<string, Flush>();
    for (let k = r.int(); k > 0; k--) {
      const [a, b] = [r.int(), r.int()];
      const [first, second] = [r.int(), r.int()];
      const [points, same] = [r.int(), r.int()];
      const at = [r.num(), r.num(), r.num()];
      r.num();
      const [lean, gap, area] = [r.num(), r.num(), r.num()];
      const sizes = [[r.num(), r.num(), r.num()], [r.num(), r.num(), r.num()]];
      // A single object’s leaf cards form one mass in the finished file. Other cutouts can flicker.
      if (same || (first === second && materials[first]!.name.startsWith("CatKit cards") && a === b)) continue;
      const names = [all[a]!.name, all[b]!.name].sort() as [string, string];
      const known = pairs.get(names.join("\n")) ?? { a: names[0], b: names[1], points: 0, area: 0, most: -1, at, lean, half, gap, sizes };
      pairs.set(names.join("\n"), known);
      known.points += points;
      known.area += area;
      if (area > known.most) Object.assign(known, { most: area, at, lean, gap, sizes });
    }
    // Fewer than three points, or less area than three of them stand for, is a sliver along an edge. Where the two lean, CatKit's checks
    // sample the finished file a little differently and may find one more, so two are enough.
    const enough = (p: Flush) => (p.lean > 0.5 ? 2 : 3);
    return [...pairs.values()].filter((p) => p.points >= enough(p) || p.area > (half * 0.01) ** 2 * enough(p)).sort((p, q) => q.area - p.area);
  };
  // Pictures are large, and few models have two faces in one plane. So the first look is without.
  const first = found(ask(pictures.map(() => Int32Array.of(0, 0, 3))));
  if (!first.length || !pictures.length) return first;
  return found(ask(pictures.flatMap((t) => {
    const { width, height, each, data } = pixelsOf(t.png);
    const whole = new Uint8Array(Math.ceil(data.length / 4) * 4);
    whole.set(data);
    return [Int32Array.of(width, height, each + 8 * wrapping(t.wrap)), new Int32Array(whole.buffer)];
  })));
}

/** The groups of pieces that hang in the air though something is near, and how far off that is. */
function apart(contacts: { pairs: Int32Array }, all: { name: string; shape: Shape }[]): { part: string; from: string; gap: number }[] {
  const { mesh } = join(...all.map(({ shape }) => new Shape({ ...shape.mesh, layers: [] })));
  const { part } = faceNames(all);
  const { pairs } = contacts;
  const r = call(op.judge, [], [-1, pairs.length, ...pairs], [mesh]);
  const loose = r.int();
  const out: { part: string; from: string; gap: number }[] = [];
  for (let k = 0; k < loose; k++) {
    const [, of, near] = [r.int(), part(r.int()), r.int()];
    const gap = r.num();
    for (let q = 0; q < 10; q++) r.num();
    if (near >= 0) out.push({ part: of, from: part(near) === of ? "the rest of it" : part(near), gap });
  }
  r.int(); // A pose has no shell reports.
  contacts.pairs = r.rest().i;
  return out;
}

/** How far a model goes into the ground on purpose, in metres, or each of its parts: `export const sunk = { fence: 0.3 }`. */
export type Sunk = number | { readonly [part: string]: number };

/** Checks what a script exports as `sunk`. */
export function sunkOf(said: unknown, parts: Part[]): Sunk {
  if (said === undefined) return 0;
  const wrong = (what: string) => new Error(`sunk: ${what} It says how many metres a model goes into the ground on purpose: export const sunk = 0.3, or for parts by name: export const sunk = { fence: 0.3 }.`);
  const deep = (x: unknown, of = "") => {
    if (typeof x !== "number" || !(x >= 0) || !Number.isFinite(x)) throw wrong(`${of}${JSON.stringify(x)} is no depth.`);
  };
  if (!said || typeof said !== "object") deep(said);
  else for (const [name, x] of Object.entries(said)) {
    if (!parts.some((p) => p.name === name)) throw wrong(`there is no part named "${name}". The parts are ${parts.map((p) => p.name).join(", ")}.`);
    deep(x, `${name}: `);
  }
  return said as Sunk;
}

/** Measures a finished model, and names what looks like a mistake. */
export function check(parts: Part[], handed = forms(parts).some(({ shape }) => handsIn(shape).length > 0), moves = false, sunk: Sunk = 0): Report {
  const all = forms(parts);
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (const { shape } of all)
    for (let a = 0; a < 3; a++) {
      low[a] = Math.min(low[a]!, shape.bounds.low[a]!);
      high[a] = Math.max(high[a]!, shape.bounds.high[a]!);
    }
  const size = [high[0]! - low[0]!, high[1]! - low[1]!, high[2]! - low[2]!] as const;
  const big = Math.max(...size);
  const notes = socketNotes(parts);
  // What is right by itself, and refused by somebody's rule for a whole file, is said and not called a mistake.
  const ideas: string[] = [];
  const pile = heapIdea(all);
  if (pile) ideas.push(pile);
  const facts: { triangles: number; pieces: number; closed: boolean }[] = [];
  const n = (x: number) => `${metres(x, big)} m`;
  // The clear rim of a card may go below the ground: nobody sees it.
  const rim = all.some(({ shape }) => shape.bounds.low[1] === low[1] && shape.mesh.layers.find((l) => l.id === MATERIAL)?.data.some((k) => cutOut(materials[k]!)));
  const kit = kitOf(parts);
  const deep = (name: string) => (typeof sunk === "number" ? sunk : sunk[name] ?? 0);
  // What goes as deep as it is said to stands on the ground.
  const above = (y: number, name: string) => (y < 0 ? Math.min(0, y + deep(name)) : y);
  const under = (p: Part) => Math.min(...forms([p]).map((q) => q.shape.bounds.low[1]));
  const begins = new Map((kit ?? []).map((p) => [p.name, above(under(p), p.name)]));
  const [least, lowest] = kit ? [low[1]!, ""] : parts.filter((p) => forms([p]).length).map((p) => [above(under(p), p.name), p.name] as const).reduce((a, b) => (b[0] < a[0] ? b : a), [Infinity, ""] as const);
  const more = (name: string) => (deep(name) ? ` more than the ${metres(deep(name), big)} m that sunk says` : "");
  // Pieces of a kit at different heights: the one that is off is named, not all the others.
  const uneven = Math.max(...begins.values()) - Math.min(...begins.values()) > big * 0.002;
  if (uneven) {
    for (const [name, y] of begins)
      if (Math.abs(y) > big * 0.002)
        notes.push(`${name} begins ${n(Math.abs(y))} ${y < 0 ? "below" : "above"} the ground${y < 0 ? more(name) : ""}, and each piece of a kit stands on it. ${y < 0 ? `Lift it: .up(${metres(-y, big)}). To keep the same pivot, set .pivot(x, y, z) to its old position afterwards.` : `Put it down with .down(${metres(y, big)}).`}`);
  } else {
    // All pieces of a kit begin at one height here.
    const y = kit ? Math.min(...begins.values()) : least;
    const which = kit ? "" : lowest;
    if (Math.abs(y) > big * (rim ? 0.02 : 0.005)) notes.push(y < 0 ? `The model reaches ${n(-y)} below the ground${more(which)}.${deep(which) ? "" : " If it should, say how deep: export const sunk = " + Math.ceil(-y * 100) / 100 + "."}` : `The model floats ${n(y)} above the ground.`);
  }
  // The file has no record of sunk. Even when the intended bases line up, a kit's lowest
  // vertex sets the support plane for the whole file. Check contact before calling a piece loose.
  const touch = Math.max(0.001, Math.hypot(...size) / 2) * 0.01;
  if (kit && !uneven && low[1]! < 0 && kit.some((p) => under(p) > low[1]! + touch)) {
    const loose = new Set(apart({ pairs: new Int32Array() }, all).map(({ part }) => part));
    for (const p of kit) {
      const y = under(p);
      if (y > low[1]! + touch && forms([p]).some(({ name }) => loose.has(name)))
        ideas.push(`${p.name} begins ${n(y - low[1]!)} above the kit's lowest point. That is right with what sunk says, but the GLB doesn't store it, and CatKit takes ${p.name} for floating. For CatKit, list the parts that float in acceptance.separateParts.`);
    }
  }
  for (const { shape } of all) {
    const r = call(op.measure, [], [], [shape.mesh]);
    facts.push({ triangles: r.i[1]!, pieces: r.i[2]!, closed: !r.i[0] });
  }
  // CatKit applies this budget to the whole file unless a pack or model declares its own.
  const triangles = facts.reduce((sum, part) => sum + part.triangles, 0);
  if (triangles > 25_000) {
    const largest = facts.reduce((best, p, i) => p.triangles > facts[best]!.triangles ? i : best, 0);
    const count = facts[largest]!.triangles;
    const target = Math.floor(count * 25_000 / triangles);
    ideas.push(`${triangles.toLocaleString("en")} triangles are more than the 25,000 that CatKit allows by default. ${all[largest]!.name} has the most (${count.toLocaleString("en")}). Unless your budget is higher, use fewer sides${target >= 4 ? ` or try .simplify(${target}) on that part` : ""}.`);
  }
  if (kit) ideas.unshift("The parts all stand apart, so this is taken for a kit. If it is one model, close the gaps.");
  if (!kit && all.length > 1) {
    const near = gaps(all.map(({ shape }) => shape.bounds), big * 0.002);
    for (const [i, { name, shape }] of all.entries()) {
      // Boxes give only a lower bound. A prop can stand by itself in a scene.
      const gap = near(i);
      if (gap > big * 0.002) {
        const grounded = shape.bounds.low[1] <= low[1]! + touch;
        (grounded ? ideas : notes).push(`${name} stands at least ${n(gap)} from the other parts. If they should meet, move it against one with .on() or .rightOf().`);
      }
    }
  }
  // Each piece of a kit stands by itself, and what is a gap in it follows its own size, not that of the whole row.
  if (kit) {
    const groups = kit.map((p) => forms([p]));
    const seen = new Set<string>();
    for (const group of groups) notes.push(...faults(group, n, seen));
    // CatKit measures the row as one model, and what is a gap follows its size. With one solid in each part there is no gap to look at.
    const row = groups.some((g) => g.length > 1) || facts.some((f) => f.pieces > 1) ? flush(all, join(...all.map((p) => p.shape)).mesh).filter((p) => p.points >= 3 && !seen.has(pair(p))) : [];
    for (const p of row.slice(0, 3)) ideas.push(`${oneplane(p)}. That is enough for a piece of its size, but CatKit measures the whole row as one model and refuses it. For CatKit: ${apartBy(p)}`);
    if (row.length > 3) ideas.push(`${row.length - 3} more ${row.length === 4 ? "pair lies" : "pairs lie"} as close, for a row of this size.`);
  } else notes.push(...faults(all, n));
  notes.push(...cardNotes(all, Math.hypot(...size), n));
  const used = new Set<Material>();
  for (const { name, shape } of all) {
    const uv = shape.mesh.layers.some((l) => l.id === UV);
    for (const k of new Set(shape.mesh.layers.find((l) => l.id === MATERIAL)?.data ?? [0])) {
      const m = materials[k]!;
      const picture = m.image ?? m.bumps ?? m.finish ?? m.shine;
      if (!uv && picture) notes.push(`${name} has no UVs for the picture "${picture.name}". Give it places on the picture with .paint((_, here) => here.color, 256) before .of().`);
      if (!used.has(m)) notes.push(...cutoutNotes(m, name));
      used.add(m);
    }
  }
  const bare = [...used].filter((m) => !m.unlit && !m.image && !m.finish && !m.glass && !m.glow.some((x) => x > 0));
  const metal = bare.filter((m) => m.metal > 0.5);
  const unseen = [...used].filter((m) => m.glass >= 0.9 && !m.pane);
  if (unseen.length) ideas.push(`Glass that lets ${Math.round(Math.max(...unseen.map((m) => m.glass)) * 100)} of 100 parts of the light through can't be seen in a game, and what stands in it seems to float. Take .glass(0.7), with a rim and a foot that are less clear.`);
  if (bare.length && bare.length === [...used].filter((m) => !m.glass && !m.glow.some((x) => x > 0)).length)
    ideas.push(`${metal.length ? `The metal${metal[0]!.name ? ` "${metal[0]!.name}"` : ""} has one colour and one shine all over` : "Every surface has one shine all over"}, which looks flat. Say what each part is made of, as in \`.color("#8a5a34").wood()\`, and end with \`finish({ … }, 0.35)\`.`);
  // A left and a right one: a lone glove on a shelf is no hand.
  const own = all.map(({ name }) => name.split(".").at(-1)!).filter((name) => /^(hand|glove|fist|mitt|mitten)s?[-_ ]?(l|r|left|right|-?1|0|2)$/i.test(name));
  if (own.length > 1 && !handed)
    ideas.push(`${own[0]} and ${own[1]} are hands of your own making, and people look at hands first. hand(bones, "RightHand", { pose: { hold: 0.016 } }), or hand(0.12, { pose }) without such bones, has a palm, a thumb and fingers that close around what it holds. The guide has more under Figures. Leave claws and paws as they are.`);
  // An animal whose legs and neck are skins of their own, pushed into the body, shows the shapes it was made of.
  const limbs = all.filter(({ name, shape }) => /^(?!.*(fur|hair|foot|feet|hoof|paw|claw|nail))(fore|hind|legs?([^a-z]|$)|(front|back|rear|left|right|[lr])[-_ ]?leg|neck|haunch|thigh)/i.test(name.split(".").at(-1)!) && Math.max(...shape.size) > big * 0.1);
  const mass = (s: Shape) => s.size.reduce((x, y) => x * y);
  const body = all.reduce((a, b) => (mass(b.shape) > mass(a.shape) ? b : a));
  const into = limbs.filter((p) => p !== body && between(p.shape.bounds, body.shape.bounds) <= 0);
  if (moves && !handed && !own.length && into.length > 2)
    ideas.push(`${into.slice(0, 2).map((p) => p.name).join(", ")} and ${into.length - 2} more are skins of their own, pushed into ${body.name}. On an animal that shows it was put together from shapes: blend(radius, ${body.name}, …) makes them one skin that flows, and .follow([…]) with all their bones bends it as one.`);
  return {
    size,
    ideas,
    parts: all.map(({ name, shape }, i) => ({
      name, size: shape.size, low: shape.bounds.low[1], high: shape.bounds.high[1], ...facts[i]!, origin: shape.origin,
      materials: [...new Set(shape.mesh.layers.find((l) => l.id === MATERIAL)?.data ?? [0])].map((k) => materials[k]!.name).filter(Boolean),
    })),
    notes,
  };
}

/** Moments of each clip that are looked at. */
const LOOKS = 8;

/** Skin that a clip draws out into points: for each shape the edge that grows most, once one is over three times as long as it was made
 * and longer by more than 6% of the model. Good knees and capes stay well below one or the other. */
function drawn(rest: { shape: Shape }[], moments: { shape: Shape }[][], size: number): { part: number; by: number; k: number; at: Point }[] {
  return rest.flatMap(({ shape }, part) => {
    const { co, corners, starts } = shape.mesh;
    const then = moments.map((m) => m[part]!.shape.mesh.co);
    let worst: { part: number; by: number; k: number; at: Point } | undefined;
    const long = (x: ArrayLike<number>, a: number, b: number) => Math.hypot(x[a]! - x[b]!, x[a + 1]! - x[b + 1]!, x[a + 2]! - x[b + 2]!);
    const seen = then.flatMap((x, k) => (x.length === co.length && then.indexOf(x) === k ? [{ x, k }] : []));
    for (let f = 0; seen.length && f + 1 < starts.length; f++)
      for (let c = starts[f]!; c < starts[f + 1]!; c++) {
        const [a, b] = [corners[c]! * 3, corners[c + 1 === starts[f + 1] ? starts[f]! : c + 1]! * 3];
        const made = long(co, a, b);
        for (const { x, k } of seen) {
          // Less than twice the largest component. Only a possible fault needs
          // the exact length (including its rounding).
          const dx = x[a]! - x[b]!, dy = x[a + 1]! - x[b + 1]!, dz = x[a + 2]! - x[b + 2]!;
          if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) <= Math.max(made, size * 0.03)) continue;
          const now = Math.hypot(dx, dy, dz);
          if (now > made * 3 && now - made > Math.max(size * 0.06, worst ? worst.by * (1 + 1e-9) : 0)) worst = { part, by: now - made, k, at: [x[a]!, x[a + 1]!, x[a + 2]!] };
        }
      }
    return worst ? [worst] : [];
  });
}

/** The height a model stands on, or nothing for one that hangs or flies as it is made. */
export function standing(parts: Part[]): number | undefined {
  const all = forms(parts).map((p) => p.shape.bounds);
  const [low, high] = [[0, 1, 2].map((a) => Math.min(...all.map((b) => b.low[a]!))), [0, 1, 2].map((a) => Math.max(...all.map((b) => b.high[a]!)))];
  return Math.abs(low[1]!) <= Math.hypot(...high.map((x, a) => x - low[a]!)) * 0.01 ? low[1] : undefined;
}

/** A pause or a return to a pose. Compare every coordinate, including the sign
 * of zero. A flip can change the order of the corners too. */
function samePose(a: { shape: Shape }[], b: { shape: Shape }[]): boolean {
  return a.length === b.length && a.every(({ shape: { mesh: x } }, i) => {
    const y = b[i]!.shape.mesh;
    if (x === y) return true;
    if (x.starts !== y.starts || x.corners !== y.corners || x.co.length !== y.co.length) return false;
    for (let k = 0; k < x.co.length; k++) if (!Object.is(x.co[k], y.co[k])) return false;
    return true;
  });
}

/** What only goes wrong while a model moves: what sinks into the ground or never touches it, what comes off the rest, and skin drawn out into points.
 * What a script calls loose is left out. */
export function strays(motion: Moving): string[] {
  const bound = (all: { name: string; shape: Shape }[]) => all.filter(({ name }) => !motion.loose.some((l) => name === l || name.startsWith(`${l}.`)));
  const rest = bound(forms(motion.still));
  const said = socketNotes(motion.parts, motion);
  // Sparks alone: nothing is left that could sink or come off.
  if (!rest.length) return said;
  const size = Math.hypot(...[0, 1, 2].map((a) => Math.max(...rest.map((p) => p.shape.bounds.high[a]!)) - Math.min(...rest.map((p) => p.shape.bounds.low[a]!))));
  const n = (x: number) => `${metres(x, size)} m`;
  const list = (names: string[]) => (names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(" and "));
  const contacts: { pairs: Int32Array } = { pairs: new Int32Array() };
  const before = new Set(apart(contacts, rest).map((l) => l.part));
  const through = piercing(motion, rest, size);
  const pose = sampling(motion);
  const stands = standing(motion.still);
  type Pose = typeof rest;
  const planes = new WeakMap<Pose, Flush[]>();
  const lain = (all: Pose) => {
    const known = planes.get(all);
    if (known) return known;
    const found = flush(all, join(...all.map((p) => p.shape)).mesh);
    planes.set(all, found);
    return found;
  };
  let start: Pose | undefined;
  const loose = new WeakMap<Pose, ReturnType<typeof apart>>();
  let still: Set<string> | undefined;
  for (const { name, speed } of motion.clips) {
    const long = motion.long(name);
    const [air, tucks] = [motion.air.has(name), motion.tucks.get(name) ?? []];
    const low = new Map<string, { by: number; at: number }>();
    const off = new Map<string, { by: number; at: number; from: string }>();
    const moments: { name: string; shape: Shape }[][] = [];
    for (let k = 0; k < LOOKS; k++) {
      const at = (long * k) / LOOKS;
      // Motion changes only the places and the normals used for lighting. Keep
      // all the times for steps and slides, and one geometry check per pose.
      const posed = bound(forms(pose(name, at)));
      const now = (start && samePose(start, posed) ? start : moments.find((p) => samePose(p, posed))) ?? posed;
      if (!k) start = now;
      moments.push(now);
      now.forEach(({ name: part, shape }, i) => {
        const by = Math.min(0, rest[i]!.shape.bounds.low[1]) - shape.bounds.low[1];
        if (!air && by > size * 0.01 && by > (low.get(part)?.by ?? 0)) low.set(part, { by, at });
      });
      if (!loose.has(now)) loose.set(now, apart(contacts, now));
      for (const { part, from, gap } of loose.get(now)!) if (gap > size * 0.01 && !before.has(part) && gap > (off.get(part)?.by ?? 0)) off.set(part, { by: gap, at, from });
    }
    const over = Math.min(...moments.flat().map((p) => p.shape.bounds.low[1])) - (stands ?? Infinity);
    if (!air && over > size * 0.02)
      said.push(`In the clip ${name}, nothing ever touches the ground: the lowest point stays ${n(over)} above it. Lower the body by that, or stretch the legs down to the ground. If it should hang in the air, write air: true in the clip.`);
    const worst = <T extends { by: number }>(all: Map<string, T>) => [...all.values()].reduce((a, b) => (b.by > a.by ? b : a));
    if (low.size) {
      const { by, at } = worst(low);
      said.push(`In the clip ${name}, ${list([...low.keys()])} go${low.size > 1 ? "" : "es"} ${n(by)} into the ground, at ${+at.toFixed(2)} s.`);
    }
    if (off.size) {
      const { by, at, from } = worst(off);
      said.push(`In the clip ${name}, ${list([...off.keys()])} come${off.size > 1 ? "" : "s"} off ${from}, by ${n(by)} at ${+at.toFixed(2)} s.`);
    }
    for (const { part, by, k, at } of drawn(rest, moments, size).slice(0, 3))
      said.push(`In the clip ${name}, the skin of ${rest[part]!.name} is drawn out by ${n(by)} into a point at ${+((long * k) / LOOKS).toFixed(2)} s, around ${at.map((x) => metres(x, size)).join(", ")}: neighbours there follow different bones. If .follow(f) shares its points out, leave that away, and each point follows the bones near it, or let the shares change more slowly there.`);
    const posed = (at: number) => bound(forms(pose(name, at)));
    const hung = air || stands === undefined ? undefined : hanging(motion, name, moments, stands, size, posed);
    if (hung)
      said.push(`In the clip ${name}, nothing touches the ground from ${+hung.from.toFixed(2)} to ${+hung.to.toFixed(2)} s, and it hangs ${n(hung.by)} above it: too long for a step, too low for a jump. Keep what carries the weight on the ground until the next thing has landed: lower the body by that, or hold the feet with reach().`);
    const slid = air || stands === undefined ? undefined : sliding(motion, name, moments, stands, size, posed);
    if (slid)
      said.push(`In the clip ${name}, ${slid.part} slides ${n(slid.by)} over the ground from ${+slid.from.toFixed(2)} to ${+slid.to.toFixed(2)} s while it stands on it. A foot that carries weight stays where it is, or lifts and steps. If it should slide, leave it.`);
    const goes = air || stands === undefined || speed === undefined ? undefined : pace(motion, name, moments, stands, size);
    if (goes !== undefined && Math.abs(goes - speed!) > 0.1 * Math.max(goes, speed!))
      said.push(`In the clip ${name}, the feet go over the ground at ${+goes.toPrecision(2)} m/s while they stand on it, and its speed is ${speed}. In a game that moves it at ${speed} m/s they slide. Write speed: ${+goes.toPrecision(2)}, or make the steps ${goes < speed! ? "longer" : "shorter"}.`);
    // Feathers and folds that lie apart at rest can press together in a pose. What lasts flickers, what brushes past in one moment doesn't.
    const first = lain(moments[0]!);
    const later = first.length ? new Set(lain(moments[LOOKS / 2]!).map(pair)) : undefined;
    const lasting = first.filter((p) => later!.has(pair(p)));
    if (lasting.length) still ??= new Set(lain(rest).map(pair));
    for (const p of lasting.filter((p) => !still!.has(pair(p))).slice(0, 3))
      said.push(`In the clip ${name}, ${piecesOf(p).replace(/^Two pieces of /, "two pieces of ")} press into one plane in two colours or materials, around ${p.at.map((x) => metres(x, size)).join(", ")}, which flickers in a game. Lay them further apart, or let both follow one bone.`);
    let deep = through(moments, tucks);
    // A point on a turning eyeball can pass the edge of its socket. Check those exits
    // with the gaze held still, keeping the actual head, lids and any movement of the eye itself.
    const eyeExit = (d: (typeof deep)[number]) =>
      d.out && moments[d.k]!.some(({ name, shape }) => name === d.a && onEye(shape, d.at));
    if (deep.some(eyeExit)) {
      const ahead = sampling(motion, true);
      const fixed = through(moments.map((_, k) => bound(forms(ahead(name, (long * k) / LOOKS)))), tucks);
      deep = deep.flatMap((d) => eyeExit(d) ? fixed.filter((f) => f.out && f.a === d.a && f.b === d.b) : [d]).sort((a, b) => b.by - a.by);
    }
    const idle = tucks.filter((t) => !deep.some((d) => d.tucked === t));
    if (idle.length) said.push(`In the clip ${name}, tucks names ${list(idle)}, and ${idle.length > 1 ? "they go" : "it goes"} into nothing. Leave ${idle.length > 1 ? "them" : "it"} out.`);
    const when = (k: number) => +((long * k) / LOOKS).toFixed(2);
    const where = (at: Point) => at.map((x) => metres(x, size)).join(", ");
    for (const { a, b, thigh, by, k, at } of deep.filter((d) => d.out).slice(0, 3))
      said.push(`In the clip ${name}, ${a} comes ${n(by)} out through ${b} at ${when(k)} s, around ${where(at)}. ${thigh ? `Let ${b} go with the thighs too: name both their bones in its .follow([…]), beside its own. Or make it wider there.` : `Give both the same bones with .follow([…]), make ${a} slimmer there, or leave out what nobody sees.`}`);
    // All that goes into something, in one line: who means it can then say so at once.
    const [deepest, ...others] = deep.filter((d) => !d.out && d.tucked === undefined);
    if (deepest) {
      const all = [deepest, ...others];
      // The bone of the two that goes into fewer things is the limb: of three plates against one head, the plates.
      const times = (bone: string) => all.filter((d) => d.bones.includes(bone)).length;
      const limbs = [...new Set(all.map(({ bones: [p, q] }) => (times(q) < times(p) ? q : p)))];
      const { a, b, by, k, at } = deepest;
      const more = others.length ? ` So ${others.length > 1 ? "do" : "does"} ${others.slice(0, 6).map((d) => `${d.a} into ${d.b}, ${n(d.by)} at ${when(d.k)} s`).join("; ")}${others.length > 6 ? `; and ${others.length - 6} more` : ""}.` : "";
      said.push(`In the clip ${name}, ${a} goes ${n(by)} into ${b} at ${when(k)} s, around ${where(at)}.${more} Hold the limb further off, or make one of them slimmer there. If ${limbs.length > 1 ? "they" : "it"} should be tucked away there, say so in the clip: tucks: ${JSON.stringify(limbs)}.`);
    }
  }
  return said;
}
