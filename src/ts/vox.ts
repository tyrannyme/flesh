import { call, op, withBytes, type Mesh } from "./kernel.ts";

// Keep the recipe with its coordinates. A change of material keeps the original paint,
// a placement carries the grid along, and a new surface has no grid to save.
interface Grid {
  commands: Int32Array;
  palette: Float64Array;
  moves: number[];
}
const grids = new WeakMap<Float64Array, Grid[]>();

export function rememberGrid(mesh: Mesh, commands: number[], palette: number[]): void {
  grids.set(mesh.co, [{ commands: Int32Array.from(commands), palette: Float64Array.from(palette), moves: [] }]);
}

export function placeGrids(from: Float64Array, to: Float64Array, m: readonly number[]): void {
  const held = grids.get(from);
  if (held) grids.set(to, held.map((g) => ({ ...g, moves: [...g.moves, ...m.slice(0, 12)] })));
}

export function joinGrids(parts: Mesh[], to: Float64Array): void {
  if (parts.some((m) => grids.has(m.co))) grids.set(to, parts.flatMap((m) => grids.get(m.co) ?? []));
}

/** One scene with the original cells of each grid in the exported parts. */
export function voxFile(parts: { name: string; shape: { mesh: Mesh } }[], notes: string[], requested = false): Uint8Array | undefined {
  const all = parts.flatMap(({ name, shape }) => {
    const held = grids.get(shape.mesh.co);
    return held?.map((grid, i) => ({ ...grid, name: held.length === 1 ? name : `${name}.${i + 1}` })) ?? [];
  });
  if (!all.length) {
    if (requested) notes.push("No VOX file. Export a shape made with voxels().");
    return;
  }
  const encoder = new TextEncoder();
  const ints = [all.length];
  const floats: Float64Array[] = [];
  for (const { name, commands, palette, moves } of all) {
    if (commands.subarray(0, 3).some((n) => n > 256)) {
      notes.push(`No VOX file. Split the grid in ${name} into grids of at most 256 cells on each side.`);
      return;
    }
    const label = encoder.encode(name);
    for (const x of withBytes([label.length], label)) ints.push(x);
    for (const x of commands) ints.push(x);
    ints.push(moves.length / 12);
    floats.push(palette, Float64Array.from(moves));
  }
  const file = call(op.vox, [], ints, [], floats);
  const trouble = file.int();
  if (!trouble) return file.bytes;
  notes.push("No VOX file. " + [
    "",
    "Use at most 255 colours across all grids.",
    "Use the same cell width for every grid and turn them in multiples of 90 degrees.",
    "Line up the edges of all grids on whole cells.",
  ][trouble]);
}
