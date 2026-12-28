import { call, op, withBytes } from "./kernel.ts";
import { pixelsOf } from "./png.ts";
import type { Texture } from "./shape.ts";

/** What `flesh --web` leaves as it is, as a script says it: `export const web = { half: false }`. */
export interface Web {
  /** Whether pictures from 1024 pixels on get half their width. They do unless this is false. */
  half?: boolean;
  /** Whether the pictures of bumps stay. Without it, those stay that show. */
  bumps?: boolean;
}

/** Checks what a script exports as `web`. */
export function webOf(said: unknown): Web {
  if (said === undefined) return {};
  const wrong = (what: string) => new Error(`web: ${what} It says what flesh --web leaves as it is, for a model that is seen up close: export const web = { half: false, bumps: true }.`);
  if (!said || typeof said !== "object") throw wrong(`${JSON.stringify(said)} is no choice.`);
  for (const [k, v] of Object.entries(said)) {
    if (k !== "half" && k !== "bumps") throw wrong(`there is no "${k}".`);
    if (v !== undefined && typeof v !== "boolean") throw wrong(`${k} is ${JSON.stringify(v)}, which is not true or false.`);
  }
  return said;
}

/** From this width on a picture is halved. A smaller one is small because somebody said so. */
const LARGE = 1024;

/** The file of a picture at half its width, and both widths. Nothing for a picture that stays: a small one, or one whose pixels show. */
export function halved(t: Texture, what: 0 | 1 | 2): { png: Uint8Array; from: number; to: number } | undefined {
  if (t.hard) return undefined;
  const { width, height, each, data } = pixelsOf(t.png);
  if (Math.max(width, height) < LARGE || width % 2 || height % 2) return undefined;
  return { png: call(op.half, [], withBytes([width, height, each, what], data)).bytes.slice(), from: width, to: width / 2 };
}

/** Whether a picture of bumps shows: whether a thousandth of its pixels leans more than 8 degrees. On twelve finished models it was
 * a fiftieth to an eighth where the bumps could be seen from as far as a game shows them, and at most a four-hundredth where they could not. */
export function shows(t: Texture): boolean {
  const { width, height, each, data } = pixelsOf(t.png);
  return call(op.steep, [], withBytes([width, height, each], data)).int() * 1000 >= width * height;
}
