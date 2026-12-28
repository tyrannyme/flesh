import type { Mesh } from "./kernel.ts";
import type { Point } from "./shape.ts";
import { cross, dot, length, plus } from "./spin.ts";

/** Where a point is beside a solid: how far outside its surface it is, below 0 inside, and the way out. */
export interface Beside { far: number; out: Point }

/** One closed piece, its triangles sorted into a tree of boxes. */
interface Piece { three: Int32Array; boxes: Float64Array; first: Int32Array; count: Int32Array; right: Int32Array }

/** How many triangles a box at the end of the tree holds. */
const FEW = 4;

/** Closed shapes, to ask of any place how deep inside or how far outside it is. Each piece of them counts for itself, so a head may go into a neck. */
export class Solids {
  #co: Float64Array;
  #normals: Float64Array;
  #pieces: Piece[] = [];
  constructor(meshes: readonly Mesh[]) {
    const co: number[] = [];
    const three: number[] = [];
    for (const m of meshes) {
      const base = co.length / 3;
      for (const x of m.co) co.push(x);
      for (let f = 0; f + 1 < m.starts.length; f++)
        for (let c = m.starts[f]! + 1; c + 1 < m.starts[f + 1]!; c++) three.push(base + m.corners[m.starts[f]!]!, base + m.corners[c]!, base + m.corners[c + 1]!);
    }
    this.#co = Float64Array.from(co);
    this.#normals = new Float64Array(co.length);
    // Normals weighted by the angle at each corner say on which side of a piece a place is, wherever the nearest point lies: Bærentzen and Aanæs, 2005.
    for (let t = 0; t < three.length; t += 3) {
      const p = [0, 1, 2].map((k) => this.#at(three[t + k]!)) as [Point, Point, Point];
      const flat = cross(plus(p[1], p[0], -1), plus(p[2], p[0], -1));
      const size = length(flat);
      if (!(size > 0)) continue;
      for (let k = 0; k < 3; k++) {
        const [a, b] = [plus(p[(k + 1) % 3]!, p[k]!, -1), plus(p[(k + 2) % 3]!, p[k]!, -1)];
        // Near enough to the angle for a side: 0 at none and 2 at half a turn.
        const wide = 1 - dot(a, b) / Math.max(length(a) * length(b), 1e-300);
        for (let i = 0; i < 3; i++) this.#normals[three[t + k]! * 3 + i]! += (flat[i]! / size) * wide;
      }
    }
    const own = Int32Array.from({ length: co.length / 3 }, (_, v) => v);
    const root = (v: number): number => {
      while (own[v] !== v) v = own[v] = own[own[v]!]!;
      return v;
    };
    for (let t = 0; t < three.length; t += 3) (own[root(three[t + 1]!)] = root(three[t]!)), (own[root(three[t + 2]!)] = root(three[t]!));
    const groups = new Map<number, number[]>();
    for (let t = 0; t < three.length; t += 3) {
      const r = root(three[t]!);
      if (!groups.has(r)) groups.set(r, []);
      groups.get(r)!.push(three[t]!, three[t + 1]!, three[t + 2]!);
    }
    for (const g of groups.values()) this.#pieces.push(this.#sorted(g));
  }
  #at(v: number): Point {
    return [this.#co[v * 3]!, this.#co[v * 3 + 1]!, this.#co[v * 3 + 2]!];
  }
  #sorted(all: number[]): Piece {
    const co = this.#co;
    const n = all.length / 3;
    const order = Array.from({ length: n }, (_, t) => t);
    const [boxes, first, count, right]: [number[], number[], number[], number[]] = [[], [], [], []];
    const mid = (t: number, a: number) => co[all[t * 3]! * 3 + a]! + co[all[t * 3 + 1]! * 3 + a]! + co[all[t * 3 + 2]! * 3 + a]!;
    const grow = (from: number, to: number): void => {
      const me = first.length;
      const [low, high] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
      for (let k = from; k < to; k++)
        for (let c = 0; c < 3; c++)
          for (let a = 0; a < 3; a++) {
            const x = co[all[order[k]! * 3 + c]! * 3 + a]!;
            low[a] = Math.min(low[a]!, x), (high[a] = Math.max(high[a]!, x));
          }
      boxes.push(...low, ...high), first.push(from), count.push(to - from), right.push(0);
      if (to - from <= FEW) return;
      const span = high.map((x, a) => x - low[a]!);
      const axis = span.indexOf(Math.max(...span));
      const part = order.slice(from, to).sort((x, y) => mid(x, axis) - mid(y, axis) || x - y);
      part.forEach((t, k) => (order[from + k] = t));
      const half = (from + to) >> 1;
      count[me] = 0;
      grow(from, half);
      right[me] = first.length;
      grow(half, to);
    };
    grow(0, n);
    return { three: Int32Array.from(order.flatMap((t) => [all[t * 3]!, all[t * 3 + 1]!, all[t * 3 + 2]!])), boxes: Float64Array.from(boxes), first: Int32Array.from(first), count: Int32Array.from(count), right: Int32Array.from(right) };
  }

  /** How far outside all of them a place is. What is further off than `most` gives `most`. */
  beside(p: Point, most = Infinity): Beside {
    let best: Beside = { far: most, out: [0, 1, 0] };
    for (const piece of this.#pieces) {
      const got = this.#nearest(piece, p, Math.max(best.far, 0));
      if (got && got.far < best.far) best = got;
    }
    return best;
  }
  /** The nearest place of one piece, unless it is outside it and further off than `most`. */
  #nearest({ three, boxes, first, count, right }: Piece, p: Point, most: number): Beside | undefined {
    const away = (k: number) => {
      let d = 0;
      for (let a = 0; a < 3; a++) {
        const x = Math.max(boxes[k * 6 + a]! - p[a]!, p[a]! - boxes[k * 6 + 3 + a]!, 0);
        d += x * x;
      }
      return d;
    };
    // Outside its box a place is outside the piece.
    const start = away(0);
    if (start > most * most) return undefined;
    let [near, spot, way]: [number, Point, Point] = [Infinity, p, [0, 1, 0]];
    const stack = [0];
    while (stack.length) {
      const k = stack.pop()!;
      if (away(k) >= near) continue;
      if (!count[k]) {
        const [a, b] = [k + 1, right[k]!];
        if (away(a) < away(b)) stack.push(b, a);
        else stack.push(a, b);
        continue;
      }
      for (let t = first[k]!; t < first[k]! + count[k]!; t++) {
        const [i, j, l] = [three[t * 3]!, three[t * 3 + 1]!, three[t * 3 + 2]!];
        const [a, b, c] = [this.#at(i), this.#at(j), this.#at(l)];
        const [u, v] = closest(p, a, b, c);
        const q = plus(plus(a, plus(b, a, -1), u), plus(c, a, -1), v);
        const d = plus(p, q, -1);
        const far = dot(d, d);
        if (far < near) {
          const n = (x: number) => this.#normals[i * 3 + x]! * (1 - u - v) + this.#normals[j * 3 + x]! * u + this.#normals[l * 3 + x]! * v;
          (near = far), (spot = q), (way = [n(0), n(1), n(2)]);
        }
      }
    }
    if (near === Infinity) return undefined;
    const d = plus(p, spot, -1);
    const size = Math.sqrt(near);
    const outside = dot(d, way) >= 0;
    const long = length(way) || 1;
    const out: Point = size > 1e-6 ? [d[0] / size, d[1] / size, d[2] / size] : [way[0] / long, way[1] / long, way[2] / long];
    return outside ? { far: size, out } : { far: -size, out: size > 1e-6 ? [-out[0], -out[1], -out[2]] : out };
  }

  /** How far it is from `from`, inside, along `way` until all of them are left behind. Nothing if it is never inside. */
  way(from: Point, way: Point): number | undefined {
    const hits: [far: number, turn: number][] = [];
    for (const { three, boxes, first, count, right } of this.#pieces) {
      const stack = [0];
      while (stack.length) {
        const k = stack.pop()!;
        let [low, high] = [0, Infinity];
        for (let a = 0; a < 3; a++) {
          const [x, y] = [(boxes[k * 6 + a]! - from[a]!) / way[a]!, (boxes[k * 6 + 3 + a]! - from[a]!) / way[a]!];
          if (way[a] === 0) {
            if (from[a]! < boxes[k * 6 + a]! || from[a]! > boxes[k * 6 + 3 + a]!) high = -1;
          } else (low = Math.max(low, Math.min(x, y))), (high = Math.min(high, Math.max(x, y)));
        }
        if (low > high) continue;
        if (!count[k]) {
          stack.push(right[k]!, k + 1);
          continue;
        }
        for (let t = first[k]!; t < first[k]! + count[k]!; t++) {
          const a = this.#at(three[t * 3]!);
          const [e, f] = [plus(this.#at(three[t * 3 + 1]!), a, -1), plus(this.#at(three[t * 3 + 2]!), a, -1)];
          // Möller and Trumbore, 1997.
          const h = cross(way, f);
          const det = dot(e, h);
          if (det === 0) continue;
          const s = plus(from, a, -1);
          const u = dot(s, h) / det;
          const q = cross(s, e);
          const v = dot(way, q) / det;
          const far = dot(f, q) / det;
          // An edge counts for both its triangles, going in and coming out alike, so no ray slips through between them.
          if (u >= -1e-9 && v >= -1e-9 && u + v <= 1 + 1e-9 && far > 0) hits.push([far, det < 0 ? -1 : 1]);
        }
      }
    }
    hits.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    // From outside in, the last crossing behind which nothing holds the place any more: out of the innermost body.
    let deep = -hits.reduce((sum, [, turn]) => sum + turn, 0);
    if (deep <= 0) return hits.at(-1)?.[0];
    for (const [far, turn] of hits) if ((deep += turn) <= 0) return far;
    return hits.at(-1)?.[0];
  }
}

/** Where on a triangle the point nearest to `p` is, as shares of its second and third corner: Ericson, Real-Time Collision Detection, 2005. */
function closest(p: Point, a: Point, b: Point, c: Point): [number, number] {
  const [ab, ac, ap] = [plus(b, a, -1), plus(c, a, -1), plus(p, a, -1)];
  const [d1, d2] = [dot(ab, ap), dot(ac, ap)];
  if (d1 <= 0 && d2 <= 0) return [0, 0];
  const bp = plus(p, b, -1);
  const [d3, d4] = [dot(ab, bp), dot(ac, bp)];
  if (d3 >= 0 && d4 <= d3) return [1, 0];
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return [d1 / (d1 - d3), 0];
  const cp = plus(p, c, -1);
  const [d5, d6] = [dot(ab, cp), dot(ac, cp)];
  if (d6 >= 0 && d5 <= d6) return [0, 1];
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return [0, d2 / (d2 - d6)];
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return [1 - w, w];
  }
  const all = va + vb + vc;
  return all > 0 ? [vb / all, vc / all] : [0, 0];
}
