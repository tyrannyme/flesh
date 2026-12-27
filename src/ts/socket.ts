import type { Point } from "./shape.ts";
import type { Turn } from "./spin.ts";
import { across } from "./spin.ts";

/** A named place on a model for a game to put things: the end of a barrel, a lamp's light, a hand. It has no shape. */
export class Socket {
  readonly place: Point;
  /** How it is turned: its front is +Z, its top +Y. */
  readonly turned: Turn;
  /** The bone or part that carries it. */
  readonly carrier?: string;
  constructor(place: Point, turned: Turn, carrier?: string) {
    this.place = place;
    this.turned = turned;
    if (carrier !== undefined) this.carrier = carrier;
  }
  /** Goes where this bone or part goes: `socket([0.8, 1, 0]).follow("RightHand")`. */
  follow(name: string): Socket {
    if (typeof name !== "string") throw new Error('follow: name the bone or part that carries the socket, as in .follow("RightHand").');
    return new Socket(this.place, this.turned, name);
  }
}

/** A place for a game to put things, such as `socket([0, 2, 0])`. `out` is the way its front looks, +Z if left out: what is put there
 * looks that way. */
export function socket(place: Point, out: Point = [0, 0, 1]): Socket {
  for (const [what, p] of [["the place", place], ["the way out", out]] as const)
    if (!Array.isArray(p) || p.length !== 3 || !p.every(Number.isFinite)) throw new Error(`socket: ${what} is ${JSON.stringify(p)}. It must be three numbers: socket([x, y, z], [0, 0, 1]).`);
  if (!out.some((x) => x)) throw new Error("socket: the way out is [0, 0, 0], which is no way. For the front, write [0, 0, 1].");
  return new Socket([...place] as unknown as Point, across(out));
}
