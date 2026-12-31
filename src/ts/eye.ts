import { maths } from "./kernel.ts";
import { join, lathe, loft, marked, mix, type Color, type Flat, type Point, type Shape } from "./shape.ts";
import { across, spun, unit } from "./spin.ts";

const [sin, cos, asin, atan2] = [maths("sin"), maths("cos"), maths("asin"), maths("atan2")];
const RAD = Math.PI / 180;

export interface Eye {
  /** The colour of the iris. It is darker at its rim and above, and lighter below, where light falls through. */
  iris?: Color;
  white?: Color;
  /** How wide the iris is, as a share of the eye, and the pupil, as a share of the iris. */
  size?: number;
  pupil?: number;
  /** The colour of the lids, that of the skin. Without one there are none, and nothing blinks. */
  lid?: Color;
  /** How far the lids are open: 1 is startled, 0.7 awake, 0.4 sleepy. */
  open?: number;
  /** Degrees that the lids lean: above 0 the inner end is lower, which looks stern, and below 0 it is higher, which looks worried. */
  lean?: number;
  /** The way it looks, as it is made. +X is the figure's left. */
  look?: Point;
  /** Makes two, with this much from the middle of one to the middle of the other. */
  apart?: number;
}

/** How far to each side the forms go that let an eye look about, and how far up and down, in degrees. */
const [FAR, HIGH] = [40, 30];
/** Where the lids meet when they are shut: a little below the middle. The lower one does the smaller part of the way. */
const SHUT = -16;
/** The lids lie this far out, in radii, and are this thick. */
const [LID, THICK] = [1.1, 0.08];
const SIDES = 22;

/** What an eye does at one moment: the way it looks, up and down for the lids, and how far it is shut. */
interface Now { look: Point; lift: number; shut: number }

/**
 * An eye around the origin that looks to +Z: a ball with an iris, a pupil and two glints, and lids that lie on it. Sink its back half into
 * the face. It has a morph `blink`, and the morphs with which `look` in a clip aims it at a place or a bone.
 */
export function eye(radius: number, options: Eye = {}): Shape {
  const { iris = "#8a5628", white = "#f7f2e8", size = 0.62, pupil = 0.55, lid, open = 0.75, lean = 0, look = [0, 0, 1], apart } = options;
  const odd = Object.keys(options).find((k) => !["iris", "white", "size", "pupil", "lid", "open", "lean", "look", "apart"].includes(k));
  if (odd) throw new Error(`eye: there is no "${odd}". It has iris, white, size, pupil, lid, open, lean, look and apart.`);
  const share = (what: string, x: number, low: number, high: number) => {
    if (!(typeof x === "number" && x >= low && x <= high)) throw new Error(`eye: ${what} is ${JSON.stringify(x)}. It must be from ${low} to ${high}.`);
  };
  if (!(typeof radius === "number" && radius > 0 && Number.isFinite(radius))) throw new Error(`eye: the radius is ${JSON.stringify(radius)}. It must be above 0, in metres.`);
  share("size", size, 0.2, 0.95), share("pupil", pupil, 0.1, 0.9), share("open", open, 0, 1), share("lean", lean, -40, 40);
  if (!Array.isArray(look) || look.length !== 3 || !look.every(Number.isFinite) || !(look[2] > 0)) throw new Error(`eye: look is ${JSON.stringify(look)}. Give the way it looks as [x, y, z] with z above 0, such as [0.3, 0, 1]. Turn the whole eye with .spin() if it sits on the side of the head.`);
  if (apart !== undefined && !(apart > radius * 2)) throw new Error(`eye: two eyes with a radius of ${radius} m can't stand ${apart} m apart. Make apart more than ${+(radius * 2).toPrecision(3)}, from middle to middle.`);

  const ahead = unit(look);
  const [aside, up] = [atan2(ahead[0], ahead[2]), asin(ahead[1])];
  const way = (yaw: number, pitch: number): Point => [sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch)];
  const still: Now = { look: ahead, lift: 0, shut: 0 };
  const forms: [name: string, now: Now][] = [
    ["lookLeft", { ...still, look: way(FAR * RAD, up) }], ["lookRight", { ...still, look: way(-FAR * RAD, up) }],
    ["lookUp", { ...still, look: way(aside, HIGH * RAD), lift: 1 }], ["lookDown", { ...still, look: way(aside, -HIGH * RAD), lift: -1 }],
    ...(lid ? [["blink", { ...still, shut: 1 }] as [string, Now]] : []),
  ];
  const one = (side: number): Shape => {
    const made = (now: Now) => join(...[globe(now), ...glints(now), ...(lid ? lids(now, side) : [])]);
    let shape = made(still);
    for (const [name, now] of forms) {
      const there = made(now).points;
      let k = 0;
      shape = shape.morph(name, () => there[k++]!);
    }
    return shape.scale(radius);
  };

  const [edge, hole] = [asin(size), asin(size * pupil)];
  const [top, low] = [20 + 32 * open, -12 - 26 * open];
  // Halfway down, the lid goes straight instead of around, and the ball makes room for it.
  const room = Math.max(0, 1 - (LID * cos(((top - SHUT) / 2) * RAD) - 0.015)) * 2;

  function globe({ look, shut }: Now): Shape {
    const stops = [180, 125, 95, 72, (edge / RAD + 72) / 2, edge / RAD, (edge / RAD) * 0.86, (hole / RAD) * 1.02, hole / RAD, 0];
    const rings = stops.map((d) => [sin(d * RAD), cos(d * RAD)] as Flat);
    const ball = lathe([[0, -1], ...rings.slice(1, -1), [0, 1]], SIDES);
    const { starts, corners, co } = ball.mesh;
    // One tone for each face between two rings, and within the iris a fade from dark above to light below.
    const tones: Color[] = [];
    for (let f = 0; f + 1 < starts.length; f++) {
      const ring = Math.floor(f / SIDES);
      for (let c = starts[f]!; c < starts[f + 1]!; c++) {
        // Before it is tilted, the ball looks up, and its top is at -Z.
        const high = -co[corners[c]! * 3 + 2]! / size;
        tones.push(ring < 5 ? white : ring === 5 ? mix(iris, "#100c0c", 0.62) : ring < 7 ? mix(mix(iris, "#100c0c", 0.35), mix(iris, "#fff4d8", 0.4), Math.min(Math.max(0.5 - 0.62 * high, 0), 1)) : "#0e0b0d");
      }
    }
    let k = 0;
    const turn = across(look);
    const small = 1 - room * shut;
    const painted = ball.paint(() => tones[k++]!).smooth().glaze(0.12);
    const [first, last] = [0, co.length / 3 - 1];
    return marked(painted.tilt(90).move((p) => spun(turn, p).map((x) => x * small) as unknown as Point), first, last);
  }
  /** Lights that lie on the ball. They stay where the light is, or nearly, when the eye turns. */
  function glints({ look, shut }: Now): Shape[] {
    const small = 1 - room * shut;
    const spot = (x: number, y: number, r: number) => {
      const place = unit([x * size + look[0] * 0.7, y * size + look[1] * 0.7, 0.75 * look[2]]);
      return lathe([[0, -0.03], [r, -0.02], [r * 0.8, 0.012], [0, 0.02]], 12).tilt(90).smooth().color("#ffffff").glow("#ffffff", 0.9)
        .move((p) => spun(across(place), [p[0], p[1], p[2] + 1]).map((v) => v * small) as unknown as Point);
    };
    return [spot(-0.42, 0.46, 0.17), spot(0.4, -0.42, 0.075)];
  }
  /** Two skins that turn around the line between the corners of the eye, as lids do. */
  function lids({ lift, shut }: Now, side: number): Shape[] {
    const turn = lean * side * RAD;
    const [s, c] = [sin(turn), cos(turn)];
    const skin = (from: number, to: number, out: number) => {
      const steps = [0, 0.03, 0.14, 0.3, 0.5, 0.74, 1].map((t) => from + (to - from) * t);
      // Keep a full section just inside each corner, then meet at a single point.
      // At 90 degrees a full section would put every point on the same line.
      const rings = [-90, -87, -75, -60, -45, -30, -15, 0, 15, 30, 45, 60, 75, 87, 90].map((degrees) => {
        if (Math.abs(degrees) === 90) {
          const x = Math.sign(degrees) * out;
          return Array<Point>(steps.length + 2).fill([x * c, x * s, 0]);
        }
        const a = degrees * RAD;
        const at = (r: number, d: number): Point => {
          const [x, y] = [r * sin(a), r * cos(a) * sin(d * RAD)];
          return [x * c - y * s, x * s + y * c, r * cos(a) * cos(d * RAD)];
        };
        // The edge is round, and the far end goes into the ball.
        return [...steps.map((d, k) => at(k ? out : out - THICK * 0.4, d)), at(0.6, to), at(out - THICK, from + Math.sign(to - from) * 4)];
      });
      return loft(rings).smooth(75).color(lid!).skin();
    };
    const [over, under] = [top + (SHUT - 4 - top) * shut + 8 * lift, low + (SHUT - low) * shut + 8 * lift];
    // Shut, the upper one lies over the lower.
    // Behind, they overlap too: an eye that hangs in the open is seen from there.
    return [skin(over, 184, LID), skin(under, -176, LID - 0.025)];
  }

  if (!apart) return one(1);
  return join(one(1).at(apart / 2, 0, 0), one(-1).at(-apart / 2, 0, 0));
}
