// A toy cannon with two clips, `fire` and `idle`, and a named place at its muzzle for a game to put the smoke.
import { ball, box, curve, drum, finish, join, lathe, moving, plate, ring, rod, socket, tube, type Flat } from "flesh";

const wood = "#c08a55", iron = "#5a6070", brass = "#e3ae45", berry = "#e2574c";

const axle = 0.17;              // height of the wheels' middle, and their radius
const hinge = [0, 0.36, 0.02] as const;
const aim = 72;                 // 90 is level

// Barrel, made upright with its hinge at the origin, muzzle up. Its mouth is far too big, on purpose.
const line = (...points: Flat[]) => curve(points, 4);
const cast = lathe([
  ...line([0, -0.24], [0.1, -0.225], [0.165, -0.15], [0.17, -0.04], [0.135, 0.12], [0.125, 0.2]),
  ...line([0.13, 0.215], [0.18, 0.25], [0.195, 0.3], [0.175, 0.345], [0.135, 0.345], [0.12, 0.32]),
  [0.11, 0.12], [0, 0.1], // back down inside
], 36).color(iron).metal(0.45);
const dark = drum(0.112, 0.012, 32).up(0.135).color("#33343c");
const bands = join(ring(0.166, 0.045, 36).up(-0.05), ring(0.133, 0.04, 36).up(0.14)).color(brass).metal(0.3);
const knob = join(ball(0.055, 24).up(-0.27), drum(0.035, 0.06, 16).up(-0.23)).color(brass).metal(0.3);
const pin = rod([-0.215, 0, 0], [0.215, 0, 0], 0.042, 20).round(0.012).color(brass).metal(0.3);
const fuse = tube([[0, -0.14, -0.15], [0, -0.15, -0.21], [0, -0.19, -0.25], [0, -0.2, -0.29]], 0.014, 12, { smooth: 4 }).color("#efe2c0").cloth();
const lay = (s: ReturnType<typeof join>) => s.tilt(aim).at(...hinge);
const barrel = lay(join(cast, dark, bands, knob, fuse)).pivot(...hinge);

// Carriage: two fat cheeks that step down to the tail, and a bed between them.
const cheek = plate([[-0.36, 0.002], [-0.27, 0.002], [0.2, 0.09], [0.22, 0.33], [0.14, 0.425], [-0.09, 0.425], [-0.12, 0.27], [-0.25, 0.25], [-0.27, 0.16], [-0.35, 0.14]], 0.07)
  .round(0.022, 3).turn("y", -90);
const carriage = join(cheek.right(0.175).mirror("x"), box(0.32, 0.07, 0.42).round(0.02).at(0, 0.14, -0.06)).color(wood).wood();
const wheel = (() => {
  const rim = lathe([[0.1, -0.035], [0.15, -0.035], [axle, -0.02], [axle, 0.02], [0.15, 0.035], [0.1, 0.035], [0.1, -0.035]], 32).color(berry);
  const web = drum(0.11, 0.04, 28).color("#f3dfb8");
  const spokes = box(0.2, 0.055, 0.04).round(0.012);
  const cross = join(spokes, spokes.spin(60), spokes.spin(120)).color(berry);
  const hub = drum(0.04, 0.1, 20).round(0.014).color(brass).metal(0.3);
  return join(rim, web, cross, hub).lean(90);
})();
const front = wheel.at(0.265, axle, 0.1), axles = rod([-0.25, axle, 0.1], [0.25, axle, 0.1], 0.025, 14).color(iron).metal(0.5);

const model = finish({ gun: { carriage: join(carriage, axles, pin.at(...hinge)), barrel, wheelL: front, wheelR: front.flip() } }, 0.2);
const muzzle = lay(ball(0.01).up(0.36)).middle;
const back = (metres: number) => ({ move: [0, 0, -metres] as const });
const roll = (metres: number) => ({ turn: [(-metres / axle) * (180 / Math.PI), 0, 0] as const });
const wheels = { 0.16: {}, 0.3: roll(0.2), 0.45: roll(0.2), 1.2: {} };

export default moving({ ...model, socket_muzzle: socket(muzzle, [0, Math.cos((aim * Math.PI) / 180), Math.sin((aim * Math.PI) / 180)]).follow("barrel") }, {
  clips: {
    fire: {
      gun: { 0.16: {}, 0.3: back(0.2), 0.45: back(0.2), 1.2: {} },
      barrel: { 0: {}, 0.16: { scale: [1.08, 1.08, 0.88] }, 0.24: { turn: [-14, 0, 0], scale: [0.95, 0.95, 1.12] }, 0.5: { turn: [6, 0, 0] }, 0.75: { turn: [-3, 0, 0] }, 1: {} },
      wheelL: wheels, wheelR: wheels,
    },
    idle: { loop: true, barrel: { 0: {}, 1.2: { turn: [-4, 0, 0] }, 2.4: {} } },
  },
});
