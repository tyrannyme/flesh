// A kit: pieces of a garden wall that a game puts together, cell by cell. Its picture shows each one from the front and the back.
import { ball, box, cone, drum, finish, join, lathe, plate, random, ring, rod, type Shape } from "flesh";

const stone = { light: "#d9ccb2", mid: "#c9b897", dark: "#b8a585", mortar: "#8f7f68" };
const wood = { light: "#c08a55", dark: "#8d5b38" }, leaf = { light: "#8cc152", dark: "#5f9a3f" }, clay = "#cf6f4a", iron = "#5a6070";

// One cell is 1 x 1 metre, with its middle at the origin of each piece. A wall runs along the middle of a cell and
// ends in the same flat cross-section on the cell's edge: 0.26 deep, 0.68 high.
const chance = random(5);
const deep = 0.26, course = 0.18;
const tones = [stone.light, stone.mid, stone.dark];
let tone = 0;
const block = (w: number, d: number) => box(w - 0.016, course - 0.014, d).round(0.035, 3).color(tones[tone++ % 3]!).stone();

/** A wall from x = from to x = to. */
const run = (from: number, to: number): Shape => {
  const long = to - from, mid = (from + to) / 2;
  const core = box(long, course * 3 - 0.02, deep - 0.05).up((course * 3 - 0.02) / 2 + 0.004).right(mid).color(stone.mortar).stone();
  const stones = [0, 1, 2].flatMap((row) => {
    const cuts = long > 0.7 ? [[0, 0.36, 0.7, 1], [0, 0.55, 1], [0, 0.3, 0.64, 1]][row]! : [[0, 1], [0, 0.6, 1], [0, 1]][row]!;
    return cuts.slice(1).map((end, k) => block((end - cuts[k]!) * long, deep + chance(-0.012, 0.012))
      .at(from + ((end + cuts[k]!) / 2) * long, course * (row + 0.5), 0));
  });
  // The cap: rounded tiles half a metre long, so a joint on the edge of a cell looks like every other joint.
  const profile = (o: number): [number, number][] => ([[-0.18, 0.53], [0.18, 0.53], [0.185, 0.58], [0.15, 0.64], [0.08, 0.675], [0, 0.685], [-0.08, 0.675], [-0.15, 0.64], [-0.185, 0.58]] as const)
    .map(([x, y]) => [x * o, 0.6 + (y - 0.6) * o]);
  const count = Math.max(1, Math.round(long / 0.5)), each = long / count;
  const tiles = Array.from({ length: count }, (_, k) => plate(profile(1), each - 0.008).round(0.018, 3).turn("y", 90).right(from + (k + 0.5) * each).color(clay));
  const cap = join(...tiles, plate(profile(0.9), long).turn("y", 90).right(mid).color("#a85537"));
  return join(core, ...stones, cap);
};

/** A pillar with a flowerpot for a hat. */
const pillar = (w: number, d: number, bush = true): Shape => {
  const stones = [0, 1, 2, 3].map((k) => box(w - (k % 2) * 0.02, 0.2, d - (k % 2) * 0.02).round(0.04, 3).up(0.1 + k * 0.193).color(tones[(tone++ + k) % 3]!).stone());
  const top = box(bush ? w + 0.05 : w, 0.07, d + 0.05).round(0.028, 3).up(0.8).color(clay);
  if (!bush) return join(...stones, top);
  const pot = lathe([[0, 0.82], [0.09, 0.82], [0.12, 0.95], [0.145, 0.95], [0.15, 1.0], [0.12, 1.0], [0.11, 0.96], [0, 0.96]], 28).color(clay);
  const green = join(ball(0.14, 20).scale(1, 0.85, 1).up(1.06), ball(0.09, 16).at(0.08, 1.03, 0.07), ball(0.09, 16).at(-0.09, 1.03, 0.05), ball(0.09, 16).at(0, 1.03, -0.09))
    .color(leaf.dark, leaf.light).leaf();
  return join(...stones, top, pot, green);
};

const straight = run(-0.5, 0.5);
const corner = join(run(-0.5, -0.17), run(-0.5, -0.17).spin(90), pillar(0.4, 0.4)); // from the left edge to the front edge
const end = join(run(-0.5, -0.07), pillar(0.4, 0.4).right(0.1));

// The gate: two slim posts and a leaf on its hinge.
const post = pillar(0.16, 0.36, false);
const posts = join(post.right(0.42), post.left(0.42));
// Planks under one arch. The two in the middle leave a round window between them.
const arch = (x: number) => 0.9 - x * x * 2.4;
const plank = (from: number, to: number, window = false) => {
  const top = [0, 0.5, 1].map((t): [number, number] => [to + (from - to) * t, arch(to + (from - to) * t)]);
  const hole = window ? Array.from({ length: 13 }, (_, k): [number, number] => {
    const a = (k / 12) * Math.PI;
    return [from + Math.sin(a) * 0.07, 0.65 + Math.cos(a) * 0.07];
  }) : [];
  return plate([[from, 0.06], [to, 0.06], ...top, ...hole], 0.05).round(0.016, 3);
};
const right = join(plank(0.004, 0.158, true), plank(0.166, 0.318));
const planks = right.mirror("x");
const bars = join(box(0.6, 0.085, 0.045).round(0.018).at(0, 0.24, 0.035), box(0.6, 0.085, 0.045).round(0.018).at(0, 0.47, 0.035)).color(wood.dark).wood();
const hinges = join(...[0.24, 0.47].map((y) => rod([-0.325, y - 0.05, 0.03], [-0.325, y + 0.05, 0.03], 0.022, 14))).color(iron).metal(0.5);
const pull = ring(0.035, 0.018, 20).tilt(90).at(0.25, 0.375, 0.03).color(iron).metal(0.5);
const door = join(planks.color(wood.light).wood(), bars, hinges, pull).pivot(-0.325, 0, 0.03);

export default finish({
  straight: straight.at(-4.8, 0, 0),
  corner: corner.at(-3.2, 0, 0),
  end: end.at(-1.6, 0, 0),
  gate: { posts, door }, // at the origin: the group itself has no place in the file, only its parts do
}, 0.25);
