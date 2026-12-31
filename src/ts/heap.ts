import { call, op } from "./kernel.ts";
import { join, Shape } from "./shape.ts";

type Place = { seed?: number } & ({ in: Shape; on?: never; wide?: never } | { on?: Shape; wide?: number; in?: never });

/** Drop closed shapes into a container, onto a surface or onto the ground. */
export function heap(what: Shape | readonly Shape[], count: number, place: Place = {}): Shape & { readonly pieces: readonly Shape[] } {
  const kinds = what instanceof Shape ? [what] : what;
  if (!Array.isArray(kinds) || !kinds.length || kinds.some((s) => !(s instanceof Shape) || !s.mesh.corners.length))
    throw new Error("heap: give a shape or a list of shapes with faces, as in heap([apple, pear], 12).");
  if (!Number.isInteger(count) || count < 1 || count > 10000)
    throw new Error(`heap: ${count} pieces. Give a whole number from 1 to 10000.`);
  const { seed = 0, wide } = place;
  if (!Number.isInteger(seed)) throw new Error("heap: give a whole number for seed, as in { seed: 3 }.");
  if (wide !== undefined && (!(wide > 0) || !Number.isFinite(wide))) throw new Error("heap: say how wide in metres, as in { wide: 0.3 }.");
  if (place.in !== undefined && (place.on !== undefined || wide !== undefined))
    throw new Error("heap: the container sets the width. Write { in: chest } or { on: table, wide: 0.3 }.");
  const support = place.in ?? place.on;
  if (support !== undefined && (!(support instanceof Shape) || !support.mesh.corners.length))
    throw new Error("heap: give a surface with faces, as in { on: table }, or leave it out for the ground.");
  const shapes = support ? [support, ...kinds] : kinds;
  const r = call(op.heap, [wide ?? 0], [count, kinds.length, seed, place.in ? 2 : support ? 1 : 0], shapes.map((s) => ({ ...s.mesh, layers: [] })));
  const trouble = r.int();
  if (trouble === 1) throw new Error(`heap: shape ${r.int() + 1} is open. Close its ends or use a solid such as ball(0.05).`);
  if (trouble === 2) {
    const fit = r.int(), which = r.int() + 1;
    if (!fit) throw new Error(`heap: shape ${which} has no room ${place.in ? "inside the container" : "on the surface"}. Try .scale(0.5) or a larger support.`);
    throw new Error(`heap: ${fit} of ${count} pieces fit. There is no room for shape ${which} next. Ask for ${fit} or use a larger support.`);
  }
  const pieces = Array.from({ length: count }, (_, i) => kinds[r.int()]!.matrix(Array.from(r.f.subarray(i * 12, i * 12 + 12))));
  const all = join(...pieces);
  return Object.assign(new Shape(all.mesh, all.origin), { pieces });
}

/** A shape alone cannot tell a pile from a flower. Look only at parts named for loose things. */
export function heapIdea(all: { name: string; shape: Shape }[]): string | undefined {
  const groups = new Map<string, Shape[]>();
  for (const { name, shape } of all) {
    const group = name.replace(/[_ -]?\d+$/, "");
    if (!/(?:^|[._ -])(?:heap|pile|coins?|treasure|apples?|pears?|fruit|pebbles?|gravel|gems?|potions?|books?|logs?)$/i.test(group)) continue;
    const list = groups.get(group) ?? [];
    list.push(shape);
    groups.set(group, list);
  }
  for (const [name, group] of groups) {
    const { mesh } = join(...group);
    if (call(op.heapCrossings, [], [], [{ ...mesh, layers: [] }]).int())
      return `Several pieces of ${name} go through each other. If they lie loose, try heap(piece, count, { in: chest }) or heap(piece, count, { on: table }).`;
  }
}
