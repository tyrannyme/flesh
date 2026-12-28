import * as words from "./index.ts";

/** What people call things elsewhere, and what to write here. */
const HERE: Record<string, string> = {
  cylinder: "drum(radius, height), or rod(from, to, radius) for a bar between two points",
  cube: "box(width, height, depth)",
  sphere: "ball(radius), or rock(radius) for even triangles",
  icosphere: "rock(radius, split)",
  torus: "ring(radius, thick)",
  capsule: "rod(length, radius).round(radius)",
  pyramid: "cone(radius, height, top, 4)",
  plane: "box(width, 0.01, depth), or plate(outline, depth)",
  extrude: "plate(outline, depth)",
  prism: "plate(outline, depth), or drum(radius, height, sides)",
  polygon: "plate(outline, depth)",
  revolve: "lathe(profile, sides)",
  pipe: "tube(path, radius)",
  sweep: "tube(path, radius, sides, { outline })",
  curve: "tube(path, radius)",
  polyhedron: "mesh(points, faces)",
  merge: "join(a, b), or blend(radius, a, b) where one flows into the other, or export { a, b } to keep them as parts of their own",
  group: "join(a, b), or export { a, b } to keep them as parts of their own",
  combine: "join(a, b), or a.union(b) to cut the inside away",
  add: "join(a, b), or a.union(b) to cut the inside away",
  subtract: "a.cut(b)",
  difference: "a.cut(b)",
  intersect: "a.keep(b)",
  intersection: "a.keep(b)",
  translate: ".at(x, y, z), or .up .down .left .right .front .back",
  position: ".at(x, y, z), or .up .down .left .right .front .back",
  moveTo: ".at(x, y, z), or .on(other) to rest it on a shape",
  rotate: '.turn("x", degrees), or .tilt .spin .lean',
  rotateX: ".tilt(degrees)",
  rotateY: ".spin(degrees)",
  rotateZ: ".lean(degrees), clockwise from the front",
  bevel: ".round(radius) for a soft edge, .chamfer(width) for a cut one",
  fillet: ".round(radius)",
  decimate: ".simplify(triangles)",
  voxel: ".remesh(size)",
  smoothUnion: "blend(radius, a, b): one skin in which they flow into each other",
  metaball: "blend(radius, a, b): one skin in which they flow into each other",
  metaballs: "blend(radius, a, b): one skin in which they flow into each other",
  sculpt: "blend(radius, a, b) for what flows together, .move(...) to push it",
  clay: "blend(radius, a, b)",
  glove: 'hand(bones, "LeftHand").leather()',
  fist: 'hand(bones, "LeftHand", { pose: "fist" })',
  finger: 'hand(bones, "LeftHand"), which has them',
  fingers: 'hand(bones, "LeftHand"), which has them',
  subdivision: ".subdivide(times)",
  subsurf: ".subdivide(times)",
  catmullClark: ".subdivide(times)",
  crease: ".subdivide(times, ([x, y, z]) => (y < 0 ? 1 : 0)) keeps the edges there sharp",
  clone: "the shape again: nothing changes it, so it can be used twice",
  copy: "the shape again: nothing changes it, so it can be used twice",
  array: ".row(count, [x, y, z]) or .around(count)",
  repeat: ".row(count, [x, y, z]) or .around(count)",
  radial: ".around(count)",
  colour: ".color(...)",
  toon: "comic({ body, arm }) in the place of finish, or .outline(width) for the dark line alone",
  cel: "comic({ body, arm }) in the place of finish, or .outline(width) for the dark line alone",
  contour: ".outline(width)",
  setColor: '.color("#rrggbb")',
  tint: '.color("#rrggbb")',
  gradient: '.color("#bottom", "#top")',
  roughness: ".rough(0.8)",
  metallic: ".metal()",
  metalness: ".metal()",
  emissive: '.glow("#rrggbb", strength)',
  emission: '.glow("#rrggbb", strength)',
  opacity: ".glass(clear)",
  billboard: "twig.card() for leaves, drawn from a twig you model",
  foliage: "twig.card(), and copies of it with .along() and .lit()",
  alpha: ".glass(clear), or twig.card() for leaves with gaps",
  transparent: ".glass(clear)",
  smoothShade: ".smooth()",
  shadeSmooth: ".smooth()",
  flatShade: ".flat()",
  bend: ".move(([x, y, z]) => [x, y, z])",
  deform: ".move(([x, y, z]) => [x, y, z])",
  animate: "moving(parts, { clips: { wave: { loop: true, arm: { 0: {}, 0.4: { turn: [0, 0, 60] }, 0.8: {} } } } })",
  animation: "moving(parts, { clips }), with clips: { wave: { arm: { 0: {}, 0.4: { turn: [0, 0, 60] } } } }",
  clip: "moving(parts, { clips }), with clips: { wave: { arm: { 0: {}, 0.4: { turn: [0, 0, 60] } } } }",
  rig: "moving(parts, { bones, clips }), with bones: { hip: { from: [0, 1, 0], to: [0, 0.5, 0] } }",
  skeleton: "moving(parts, { bones, clips }), with bones: { hip: { from: [0, 1, 0], to: [0, 0.5, 0] } }",
  bone: "moving(parts, { bones, clips }), with bones: { hip: { from: [0, 1, 0], to: [0, 0.5, 0] } }",
  weight: '.follow("bone"), or .follow((p) => ({ hip: p[1], knee: 1 - p[1] })). Points find their bones without it',
  skin: '.follow("bone"), or .follow((p) => ({ hip: p[1], knee: 1 - p[1] })). Points find their bones without it',
  blendshape: '.morph("blink", (p) => [p[0], p[1] * 0.2, p[2]])',
  shapeKey: '.morph("blink", (p) => [p[0], p[1] * 0.2, p[2]])',
  origin: ".pivot(x, y, z)",
  setOrigin: ".pivot(x, y, z)",
  center: ".at(x, y, z): shapes start centred on the origin",
  ground: ".stand()",
  worn: "finish({ … }, 0.35)",
  wear: "finish({ … }, 0.35)",
};

const own = (o: object) => Object.getOwnPropertyNames(o);
/** Every word a script can use: the exports, and what a shape can do. */
const all = (): string[] => {
  const some = words.box(1, 1, 1);
  return [...Object.entries(words).flatMap(([name, word]) => (word === undefined ? [] : [name])), ...own(Object.getPrototypeOf(some)), ...own(some)].filter((w) => w !== "constructor" && w !== "mesh" && w !== "Shape");
};

function steps(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
    row = next;
  }
  return row[b.length]!;
}

/** An error's message, with what to write instead where a script used a word that isn't there. */
export function explain(error: Error): string {
  const text = error.message;
  const word =
    /export named '(\w+)'/.exec(text)?.[1] ?? /^(\w+) is not defined/.exec(text)?.[1] ?? /(?:^|\.)(\w+) is not a function/.exec(text)?.[1];
  if (!word) return text;
  const real = all();
  if (real.includes(word) && word in words) return `${word} is there, but this script doesn't import it. Add it to: import { ${word} } from "flesh"`;
  // What a shape does, asked for as if it stood alone.
  if (real.includes(word)) return /export named|is not defined/.test(text) ? `There is no ${word} on its own. It is something a shape does: ${["union", "cut", "keep"].includes(word) ? `a.${word}(b)` : `shape.${word}(…)`}.` : /not a function/.test(text) ? `Only one shape has .${word}, and this is a list or a group of shapes. Write join(...list), or each(group, (shape) => shape.${word}(…)).` : text;
  if (HERE[word]) return `There is no ${word}. Write ${HERE[word]}.`;
  const near = real.map((w) => [steps(word.toLowerCase(), w.toLowerCase()), w] as const).sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1))[0]!;
  return near[0] <= Math.max(1, word.length / 3) ? `There is no ${word}. Did you mean ${near[1]}?` : /not a function/.test(text) ? `There is no ${word}. The guide lists every word.` : text;
}
