// A bench for a garden of giant fruit. Painted by place, and bitten: the outline of its back steps in.
import { ball, curve, finish, join, lathe, plate, type Point, type Shape } from "flesh";

const melon = { flesh: "#ee5a5f", pale: "#f3f0cf", rind: "#7fb84a", stripe: "#3f7d3a", seed: "#3b2a2c" };

// Wavy dark stripes that run from the foot of the melon to its rim.
const striped = (angle: number, y: number) =>
  Math.sin(angle * 8 + 0.55 * Math.sin(y * 24) + 0.3 * Math.sin(y * 47 + angle * 3)) > 0.2 ? melon.stripe : melon.rind;

// The seat: half a melon, flat on top, with a soft rim.
const bowl = lathe(curve([[0.3, 0.004], [0.46, 0.06], [0.6, 0.22], [0.645, 0.4], [0.62, 0.455], [0.57, 0.462]], 5), 48)
  .color(melon.rind)
  .paint(([x, y, z]) => (y > 0.43 ? melon.pale : striped(Math.atan2(z, x), y)), 1024)
  .glaze();
const cushion = lathe(curve([[0, 0.3], [0.56, 0.3], [0.575, 0.44], [0.54, 0.485], [0.4, 0.5], [0, 0.505]], 4), 48).color(melon.flesh)
  .paint(([x, , z]) => (Math.hypot(x, z) > 0.535 ? "#f6b9a4" : melon.flesh), 1024).glaze();

// The back: a thick slice, standing on its cut side, with a bite out of its top corner.
const R = 0.52;
const bites = [[0.27, 0.47, 0.115], [0.42, 0.33, 0.1]] as const;
const outline = Array.from({ length: 97 }, (_, k): [number, number] => {
  const a = (k / 96) * Math.PI, dir = [Math.cos(a), Math.sin(a)] as const;
  let r: number = R;
  for (const [x, y, wide] of bites) { // where the line from the middle meets the bite
    const along = dir[0] * x + dir[1] * y, off = x * x + y * y - along * along;
    if (off < wide * wide) r = Math.min(r, along - Math.sqrt(wide * wide - off));
  }
  return [dir[0] * r, dir[1] * r];
});
const lay = (s: Shape) => s.tilt(-10).at(0, 0.445, -0.29);
const slice = plate(outline, 0.17).round(0.035, 3).remesh(0.02).relax(3) // even triangles: paint left specks on the long thin ones of a plate
  .paint(([x, y]) => {
    const r = Math.hypot(x, y);
    return r > R - 0.035 ? melon.rind : r > R - 0.075 ? melon.pale : melon.flesh;
  }, 1024).glaze();

// Fat seeds: drops, pointing to the middle of the melon.
const drop = ball(0.034, 16).scale(0.72, 1.25, 0.4).move(([x, y, z]) => [x * (1 - Math.max(0, -y) * 14), y, z]).color(melon.seed).glaze();
const spots: Point[] = [[-0.33, 0.17, 0], [-0.19, 0.31, 0], [0.02, 0.36, 0], [0.31, 0.11, 0], [-0.1, 0.17, 0], [0.13, 0.19, 0]];
const seeds = join(...spots.flatMap(([x, y]) => {
  const seed = drop.lean((Math.atan2(x, y) * 180) / Math.PI);
  return [seed.at(x, y, 0.085), seed.at(x, y, -0.085)];
}));

export default finish({ seat: join(bowl, cushion), back: lay(join(slice, seeds)) }, 0.1);
