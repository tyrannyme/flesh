import { maths } from "./kernel.ts";
import type { Point } from "./shape.ts";

/** A turn as a quaternion. */
export type Turn = readonly [x: number, y: number, z: number, w: number];

const [sin, cos, asin, atan2] = [maths("sin"), maths("cos"), maths("asin"), maths("atan2")];
const RAD = Math.PI / 180;

export const STILL: Turn = [0, 0, 0, 1];
export const undo = ([x, y, z, w]: Turn): Turn => [-x, -y, -z, w];
/** First `b`, then `a`. */
export const after = ([ax, ay, az, aw]: Turn, [bx, by, bz, bw]: Turn): Turn => [
  aw * bx + ax * bw + ay * bz - az * by,
  aw * by - ax * bz + ay * bw + az * bx,
  aw * bz + ax * by - ay * bx + az * bw,
  aw * bw - ax * bx - ay * by - az * bz,
];

export const plus = (a: Point, b: Point, much = 1): Point => [a[0] + b[0] * much, a[1] + b[1] * much, a[2] + b[2] * much];
export const dot = (a: Point, b: Point): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Point, b: Point): Point => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const length = (a: Point): number => Math.sqrt(dot(a, a));
export const unit = (a: Point): Point => plus([0, 0, 0], a, 1 / length(a));

export function spun(t: Turn, p: Point): Point {
  const v: Point = [t[0], t[1], t[2]];
  const c = cross(v, p);
  return plus(plus(p, c, 2 * t[3]), cross(v, c), 2);
}

/** Degrees around x, then y, then z. */
export function turned([x, y, z]: Point): Turn {
  const [a, b, c] = [(x * RAD) / 2, (y * RAD) / 2, (z * RAD) / 2];
  const [sa, ca, sb, cb, sc, cc] = [sin(a), cos(a), sin(b), cos(b), sin(c), cos(c)];
  return [sa * cb * cc - ca * sb * sc, ca * sb * cc + sa * cb * sc, ca * cb * sc - sa * sb * cc, ca * cb * cc + sa * sb * sc];
}

/** The same turn as degrees around x, then y, then z: of all the ways to say it, the one nearest to `before`. */
export function degrees(t: Turn, before: Point = [0, 0, 0]): Point {
  const [ex, ey, ez] = [spun(t, [1, 0, 0]), spun(t, [0, 1, 0]), spun(t, [0, 0, 1])];
  const straight = Math.abs(ex[2]) > 0.9999999;
  const y = asin(Math.min(1, Math.max(-1, -ex[2])));
  const x = straight ? atan2(-ez[1], ey[1]) : atan2(ey[2], ez[2]);
  const z = straight ? 0 : atan2(ex[1], ex[0]);
  const near = (way: Point): Point => way.map((v, a) => v / RAD + 360 * Math.round((before[a]! - v / RAD) / 360)) as unknown as Point;
  const [one, other] = [near([x, y, z]), near([x + Math.PI, Math.PI - y, z + Math.PI])];
  const far = (p: Point) => p.reduce((sum, v, a) => sum + Math.abs(v - before[a]!), 0);
  return far(other) < far(one) - 1e-9 ? other : one;
}

/** The turn that brings x, y and z to these three ways, which stand square on each other. */
export function frame(x: Point, y: Point, z: Point): Turn {
  const [a, b, c] = [x[0], y[1], z[2]];
  const large = Math.max(a + b + c, a, b, c);
  if (large === a + b + c) return whole([y[2] - z[1], z[0] - x[2], x[1] - y[0], 1 + a + b + c]);
  if (large === a) return whole([1 + a - b - c, x[1] + y[0], z[0] + x[2], y[2] - z[1]]);
  if (large === b) return whole([x[1] + y[0], 1 + b - a - c, y[2] + z[1], z[0] - x[2]]);
  return whole([z[0] + x[2], y[2] + z[1], 1 + c - a - b, x[1] - y[0]]);
}
function whole(q: Turn): Turn {
  const long = Math.sqrt(q.reduce((sum, v) => sum + v * v, 0));
  return q.map((v) => v / long) as unknown as Turn;
}

/** The turn that brings the front to look this way, with the top up as far as it can be. */
export function across(out: Point): Turn {
  const z = unit(out);
  const x = Math.abs(z[1]) > 0.9999 ? ([1, 0, 0] as Point) : unit(cross([0, 1, 0], z));
  return frame(x, cross(z, x), z);
}
