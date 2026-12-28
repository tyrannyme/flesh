// A racing car: a body from three lofts that share one cross-section, a cockpit cut out of it, and wheels from drums.
import { ball, box, drum, finish, join, loft, rod, type Point } from "flesh";

const red = "#df182e", pink = "#ff6570", deep = "#b51232", dark = "#321622", alloy = "#f4d7ce";

/** A ring of the body at x: how high its middle is, half its height and half its width. */
const ring = (x: number, y: number, high: number, wide: number) =>
  Array.from({ length: 28 }, (_, k): Point => [x, y + high * Math.cos((k * Math.PI) / 14), wide * Math.sin((k * Math.PI) / 14)]);

const nose = loft([ring(-2.5, 0.64, 0.26, 0.32), ring(-2.4, 0.64, 0.33, 0.38), ring(-2.05, 0.65, 0.39, 0.43), ring(-0.55, 0.68, 0.46, 0.49)]).color(red);
const cockpit = loft([ring(-0.56, 0.68, 0.475, 0.505), ring(0.28, 0.69, 0.48, 0.5), ring(1, 0.69, 0.445, 0.485)])
  .cut(ball(0.49).scale(1.15, 0.85, 0.75).at(0.55, 1.25, 0)).color(pink);
const tail = loft([ring(0.99, 0.69, 0.43, 0.47), ring(1.42, 0.75, 0.43, 0.45), ring(2.12, 0.79, 0.3, 0.33), ring(2.57, 0.77, 0.13, 0.16), ring(2.7, 0.76, 0.035, 0.045)]).color(deep);
const fairing = ball(0.4).scale(1.58, 1, 0.55).at(1.45, 1, 0).color(deep);
const seat = box(0.12, 0.41, 0.5).round(0.055).lean(14).at(0.9, 1.05, 0).color(dark);
const grille = ball(0.3).scale(0.36, 0.87, 1).at(-2.49, 0.64, 0).color(dark);
const vents = box(0.035, 0.32, 0.05).round(0.01).lean(9).row(9, [0.081, 0, 0]).at(-1.13, 0.74, 0.461).mirror("z").color("#710e2b");
const exhaust = join(
  ...[0, 1, 2, 3].map((k) => rod([-0.72 + k * 0.17, 0.56, 0.45], [-0.35 + k * 0.17, 0.42, 0.59], 0.048)),
  rod([-0.36, 0.42, 0.59], [2.23, 0.42, 0.59], 0.072),
).mirror("z").color(alloy);

/** Both wheels of an axle at x. */
const pair = (x: number, r: number) => {
  const tyre = drum(r, 0.224, 48).round(0.064).color("#211924");
  const rim = drum(r * 0.62, 0.235, 48).color(alloy);
  const hub = join(drum(r * 0.49, 0.25, 40).color(red), drum(0.095, 0.29, 24).color(alloy), drum(0.055, 0.31, 6).color(dark));
  const holes = drum(0.025, 0.26, 10).front(r * 0.36).around(10).color(dark);
  return join(tyre, rim, hub, holes).tilt(90).at(x, r, 0.73).mirror("z");
};
const wheels = join(pair(-1.89, 0.45), pair(1.73, 0.51));
const axles = join(rod([-1.89, 0.45, -0.75], [-1.89, 0.45, 0.75], 0.075), rod([1.73, 0.51, -0.75], [1.73, 0.51, 0.75], 0.075)).color(dark);

export default finish({ nose, cockpit, seat, tail, fairing, grille, vents, exhaust, wheels, axles }, 0.4);
