import type { Place } from "./glb.ts";

/**
 * Parts that move other parts and bend shapes. A bone is a part, so a hat can belong to a head. Where the bones stand
 * is the pose that the shapes were made in.
 */
export interface Skeleton {
  name: string;
  /** Names of parts. The weights of a shape have one number for each, in this order. */
  bones: string[];
}

export type Extras = { [word: string]: number | string | boolean | readonly number[] };

/** A movement with a name, such as "walk". */
export interface Clip {
  name: string;
  /** Whether it goes on from its end to its start. Games read it from the clip's extras. */
  loop?: boolean;
  /** How fast it goes over the ground, in metres a second, for one that is played in place. */
  speed?: number;
  /** The layer whose bones it moves, so a game can play it together with a clip of another layer. */
  layer?: string;
  /** What else a game wants to know of it, such as when a hand lets go. */
  extras?: Extras;
  tracks: Track[];
}

/** One thing that changes on one part. Between two keys the value goes straight from one to the other. */
export interface Track {
  part: string;
  /** Its place, its turn as quaternions, its scale, or how far each of its morphs is on. Places are in the part it belongs to. */
  what: "at" | "turn" | "scale" | "morphs";
  /** In seconds, each later than the one before. */
  times: ArrayLike<number>;
  /** The numbers of every key, one after another. */
  values: ArrayLike<number>;
  /** Keep each value until the next key. */
  hold?: boolean;
}

/** Three rows of four. */
export type Matrix = readonly number[];

export const NOWHERE: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];

export const times = (a: Matrix, b: Matrix): Matrix =>
  [0, 1, 2].flatMap((r) => [0, 1, 2, 3].map((c) => a[r * 4]! * b[c]! + a[r * 4 + 1]! * b[4 + c]! + a[r * 4 + 2]! * b[8 + c]! + (c === 3 ? a[r * 4 + 3]! : 0)));

export function placed({ at: [x, y, z] = [0, 0, 0], turn: [a, b, c, d] = [0, 0, 0, 1], scale: [sx, sy, sz] = [1, 1, 1] }: Place): Matrix {
  return [
    (1 - 2 * (b * b + c * c)) * sx, 2 * (a * b - c * d) * sy, 2 * (a * c + b * d) * sz, x,
    2 * (a * b + c * d) * sx, (1 - 2 * (a * a + c * c)) * sy, 2 * (b * c - a * d) * sz, y,
    2 * (a * c - b * d) * sx, 2 * (b * c + a * d) * sy, (1 - 2 * (a * a + b * b)) * sz, z,
  ];
}

/** The way back, or undefined where something is squeezed flat. */
export function back(m: Matrix): Matrix | undefined {
  const [a, b, c, x, d, e, f, y, g, h, i, z] = m as unknown as [number, number, number, number, number, number, number, number, number, number, number, number];
  const size = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (!size || !Number.isFinite(size)) return undefined;
  const turned = [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d].map((v) => v / size);
  return [0, 1, 2].flatMap((r) => {
    const [p, q, s] = [turned[r * 3]!, turned[r * 3 + 1]!, turned[r * 3 + 2]!];
    return [p, q, s, -(p * x + q * y + s * z)];
  });
}
