import type { Part } from "./glb.ts";
import { maths } from "./kernel.ts";
import { carrierOf, Moving } from "./motion.ts";
import { Shape } from "./shape.ts";
import { Socket } from "./socket.ts";

export const refuse = (what: string, instead: string) => () => {
  throw new Error(`${what} gives something else on every run, so the same script would make another model. ${instead}`);
};

/** The parts of Math that differ between computers or runs, from the engine instead. */
export function same(): Partial<Math> {
  const atan2 = maths("atan2");
  return {
    ...Object.fromEntries((["sin", "cos", "tan", "asin", "acos", "exp", "pow"] as const).map((name) => [name, maths(name)])),
    atan2,
    atan: (x) => atan2(x, 1),
    log: maths("ln"),
    random: refuse("Math.random", "Use random(seed) from flesh."),
  };
}

/** What a script exports, as named parts. */
export function partsOf(made: unknown, name: string): Part[] {
  if (made === undefined) throw new Error("The script exports nothing. End it with: export default { seat, legs }");
  if (made instanceof Moving) return made.still;
  if (made instanceof Shape) return [shapedPart(name, made, name)];
  const carried = new Map<Part, string>();
  const parts = hung(within(made, "", carried), carried);
  const shaped = (all: Part[]): boolean => all.some((p) => p.shape || shaped(p.parts));
  if (!shaped(parts)) throw new Error(parts.length ? "The script exports no shape, only places for some. Add the parts to look at." : "The script exports an empty model.");
  return parts;
}

/** Puts each part into the one that it follows, so that a game that moves a hut moves its door. A shape that follows what is no part here, such
 * as the bone of a figure that is only shown, stays where it is. */
function hung(parts: Part[], carried: Map<Part, string>): Part[] {
  if (!carried.size) return parts;
  const paths = new Map<string, Part>();
  const known = (all: Part[], above: string) => all.forEach((p) => {
    const path = above + p.name;
    if (paths.has(path)) throw new Error(`"${path}" gives two parts the same path. Give one another name without dots.`);
    paths.set(path, p);
    known(p.parts, `${path}.`);
  });
  known(parts, "");
  const holds = (p: Part, x: Part): boolean => p === x || p.parts.some((q) => holds(q, x));
  const to = new Map<Part, Part>();
  for (const [path, p] of paths) {
    const name = carried.get(p);
    if (name === undefined) continue;
    const found = [...paths].filter(([q, x]) => x !== p && (x.shape || !x.place) && (q === name || q.endsWith(`.${name}`)));
    const [one] = found.filter(([q]) => q === name).concat(found);
    if (found.length > 1 && one![0] !== name) throw new Error(`${path} follows "${name}", but ${found.length} parts have that name. Say which: ${found.map(([q]) => `"${q}"`).join(", ")}.`);
    if (one) to.set(p, one[1]);
    else if (!p.shape) throw new Error(`${path} follows "${name}", but no part has that name, and nothing moves here. Name a part, leave out .follow, or end with export default moving({ … }, { bones, clips }).`);
  }
  const without = (all: Part[]): Part[] => all.filter((p) => !to.has(p)).map((p) => Object.assign(p, { parts: without(p.parts) }));
  const left = without(parts);
  // One after the other, so that a ring of parts that follow each other is seen before it closes.
  for (const [p, on] of to) {
    if (holds(p, on)) throw new Error(`${p.name} follows ${on.name}, which follows ${p.name}. One of them must stand by itself.`);
    on.parts.push(p);
  }
  // Once its last part has gone to its carrier, an empty group would be read as a socket.
  const keep = (part: Part): boolean => {
    part.parts = part.parts.filter(keep);
    return !!(part.shape || part.place || part.parts.length);
  };
  return left.filter(keep);
}

function shapedPart(name: string, shape: Shape, path: string): Part {
  if (!shape.mesh.corners.length) throw new Error(`${path} has no faces. Give it a surface or leave it out of the model.`);
  return { name, shape, parts: [] };
}

function within(from: unknown, place: string, carried: Map<Part, string>): Part[] {
  if (from instanceof Moving) throw new Error(`${place} is a moving model inside another one. Put all parts in one: export default moving({ … }, { bones, clips }).`);
  if (!from || typeof from !== "object") throw new Error(`${place || "The export"} is ${JSON.stringify(from)}, not a shape.`);
  return Object.entries(from).map(([name, value]) => {
    const part: Part = value instanceof Socket ? { name, place: { at: value.place, turn: value.turned }, parts: [] }
      : value instanceof Shape ? shapedPart(name, value, place ? `${place}.${name}` : name) : { name, parts: within(value, place ? `${place}.${name}` : name, carried) };
    const by = value instanceof Socket ? value.carrier : value instanceof Shape ? carrierOf(value) : undefined;
    if (by !== undefined) carried.set(part, by);
    return part;
  });
}
