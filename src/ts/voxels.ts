import { rememberGrid } from "./vox.ts";
import { call, op } from "./kernel.ts";
import { linear, Shape, type Color, type Point } from "./shape.ts";

type Axis = "x" | "y" | "z";
interface Grid {
  box(at: Point, size: Point, color: Color | null): void;
  ellipsoid(at: Point, size: Point, color: Color | null): void;
  layer(y: number, rows: readonly string[], key: Record<string, Color | null>): void;
  mirror(axis: Axis): void;
}

export type Voxels = Shape & { readonly count: number; readonly voxelSize: Point; readonly colors: number };

function dimensions(size: Point, who: string): void {
  if (!Array.isArray(size) || size.length !== 3 || ![...size].every((n) => Number.isInteger(n) && n >= 1 && n <= 4096))
    throw new Error(`${who}: give the grid three whole sizes from 1 to 4096, as in [8, 4, 8].`);
}

function axisOf(axis: Axis): number {
  const i = ["x", "y", "z"].indexOf(axis);
  if (i < 0) throw new Error('voxels: mirror along "x", "y" or "z".');
  return i;
}

/** Paint a centred grid, from its low corner. Each cell is one sixteenth of a metre across by default. */
export function voxels(size: Point, paint: (grid: Grid) => void, { unit = 1 / 16 } = {}): Voxels {
  dimensions(size, "voxels");
  size = [...size];
  if (size.reduce((n, side) => n * (side + 2), 1) > 258 ** 3) throw new Error("voxels: this grid needs too many cells. Split it into smaller grids, for example [256, 256, 256].");
  if (!Number.isFinite(unit) || unit <= 0 || !Number.isFinite(unit * Math.max(256, ...size)) || unit / 2 === 0)
    throw new Error("voxels: give a positive cell width in metres, as in { unit: 1 / 16 }.");
  if (typeof paint !== "function") throw new Error("voxels: give a function to paint the grid, as in g => g.box([0, 0, 0], [1, 1, 1], \"#abc\").");
  const palette = [unit];
  const colors = new Map<string, number>();
  function ink(color: Color | null) {
    if (color === null) return 0;
    const rgba = linear(color);
    const key = rgba.join(",");
    if (!colors.has(key)) {
      palette.push(...rgba);
      colors.set(key, colors.size + 1);
    }
    return colors.get(key)!;
  }
  const commands = [...size, 0];
  function add(...args: number[]) {
    commands[3]!++;
    commands.push(...args);
  }
  function solid(kind: number, at: Point, span: Point, color: Color | null) {
    const who = kind ? "voxels.ellipsoid" : "voxels.box";
    dimensions(span, who);
    if (!Array.isArray(at) || at.length !== 3 || size.some((n, i) => !Number.isInteger(at[i]) || at[i]! < 0 || at[i]! + span[i]! > n))
      throw new Error(`${who}: start at a whole cell and fit the whole shape inside [${size}].`);
    add(kind, ...at, ...span, ink(color));
  }
  paint({
    box: (at, span, color) => solid(0, at, span, color),
    ellipsoid: (at, span, color) => solid(1, at, span, color),
    mirror: (axis) => add(2, axisOf(axis)),
    layer(y, rows, key) {
      const w = rows?.[0]?.length;
      if (!Number.isInteger(y) || y < 0 || y >= size[1] || !Array.isArray(rows) || !w || w > size[0] || rows.length > size[2] || rows.some((row) => typeof row !== "string" || row.length !== w))
        throw new Error(`voxels.layer: use equal rows that fit [${size}] and a whole y from 0 to ${size[1] - 1}.`);
      const marks = new Map<string, number>([[".", -1], [" ", -1]]);
      const layer: number[] = [];
      for (const row of rows) for (let x = 0; x < w; x++) {
        const mark = row[x]!;
        if (!marks.has(mark)) {
          if (!key || !Object.hasOwn(key, mark)) throw new Error(`voxels.layer: give "${mark}" a colour in the key or use "." to leave the cell alone.`);
          marks.set(mark, ink(key[mark]!));
        }
        layer.push(marks.get(mark)!);
      }
      add(3, y, w, rows.length);
      for (const cell of layer) commands.push(cell);
    },
  });
  commands.push(colors.size);
  const r = call(op.voxels, palette, commands);
  const trouble = r.int();
  if (trouble === 1) throw new Error("voxels: the grid is empty. Paint at least one cell.");
  if (trouble === 2) throw new Error("voxels: the surface has over a million grid corners. Split it into smaller grids.");
  const count = r.int();
  const used = r.int();
  const mesh = r.mesh();
  rememberGrid(mesh, commands, palette);
  return Object.assign(new Shape(mesh), { count, voxelSize: size, colors: used });
}
