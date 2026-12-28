import { flat, metres } from "./check.ts";
import type { Part } from "./glb.ts";
import { picture } from "./picture.ts";
import { join, type Point, type Shape } from "./shape.ts";

const whole = (parts: Part[]): Shape => join(...flat(parts).map((p) => p.shape));

/** Two models from the same sides and at the same scale: the first above, the second below. */
export function both(a: Part[], b: Part[], from?: Point[]): { width: number; height: number; rgb: Uint8Array } {
  const [x, y] = [whole(a).bounds, whole(b).bounds];
  const far = (end: "low" | "high", pick: (...n: number[]) => number) => x[end].map((n, k) => pick(n, y[end][k]!)) as unknown as Point;
  const frame = { low: far("low", Math.min), high: far("high", Math.max) };
  const [up, down] = [a, b].map((parts) => picture(parts, { frame, ...(from ? { from } : {}) })) as [ReturnType<typeof picture>, ReturnType<typeof picture>];
  const rgb = new Uint8Array(up.rgb.length * 2);
  rgb.set(up.rgb);
  rgb.set(down.rgb, up.rgb.length);
  rgb.fill(255, up.rgb.length, up.rgb.length + up.width * 4 * 3);
  return { width: up.width, height: up.height * 2, rgb };
}

/** Places spread evenly over a surface, the same ones every time. */
function spread(s: Shape, count: number): Point[] {
  const { co, starts, corners } = s.triangulate().mesh;
  const at = (c: number): Point => [co[corners[c]! * 3]!, co[corners[c]! * 3 + 1]!, co[corners[c]! * 3 + 2]!];
  const three: [Point, Point, Point, number][] = [];
  let all = 0;
  for (let f = 0; f + 1 < starts.length; f++) {
    const [p, q, r] = [at(starts[f]!), at(starts[f]! + 1), at(starts[f]! + 2)];
    const [u, v] = [[0, 1, 2].map((k) => q[k]! - p[k]!), [0, 1, 2].map((k) => r[k]! - p[k]!)] as [number[], number[]];
    const area = Math.hypot(u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!) / 2;
    three.push([p, q, r, area]);
    all += area;
  }
  const out: Point[] = [];
  let left = 0.5;
  for (const [p, q, r, area] of three)
    for (left += (area / all) * count; left >= 1; left--) {
      // The sequence with the least clumps in two directions (Roberts, 2018).
      let [s, t] = [(out.length * 0.7548776662466927) % 1, (out.length * 0.5698402909980532) % 1];
      if (s + t > 1) [s, t] = [1 - s, 1 - t];
      out.push(p.map((x, k) => x + (q[k]! - x) * s + (r[k]! - x) * t) as unknown as Point);
    }
  return out;
}

/** How a model differs from another, in lines to read. `joints` are the bones that mine has in its file. */
export function differs(mine: Part[], other: Part[], name: string, joints: readonly string[] = []): string[] {
  const [a, b] = [whole(mine), whole(other)];
  const big = Math.max(...b.size);
  const m = (x: number) => metres(x, big);
  const lines = [`${name}  ${b.size.map(m).join(" × ")} m, and this one ${a.size.map((x, k) => `${Math.round((x / (b.size[k]! || 1)) * 100)}%`).join(" × ")} of that`];
  const off = (from: Shape, to: Shape) => {
    const places = spread(from, 1500);
    const feet = to.near(places);
    return places.map((p, i) => ({ p, far: Math.hypot(...p.map((x, k) => x - feet[i]![k]!)) })).sort((x, y) => x.far - y.far);
  };
  const say = (what: string, list: { p: Point; far: number }[], worst: string) => {
    const last = list.at(-1)!;
    const most = list[Math.floor(list.length * 0.9)]!.far;
    return `  nine tenths of ${what} within ${m(most)} m${last.far > big * 0.03 ? `. ${worst} ${m(last.far)} m away, around ${last.p.map(m).join(", ")}` : ""}`;
  };
  lines.push(say("its surface has yours", off(b, a), "What it has and you don't is up to"));
  lines.push(say("yours has its surface", off(a, b), "What you have and it doesn't is up to"));
  const [mineNames, names] = [flat(mine), flat(other)].map((l) => new Set(l.flatMap((p) => p.name.split(".")))) as [Set<string>, Set<string>];
  for (const path of joints) for (const n of path.split(".")) mineNames.add(n);
  const gone = [...names].filter((n) => !mineNames.has(n));
  if (gone.length) lines.push(`  parts it has and you don't: ${gone.slice(0, 12).join(", ")}${gone.length > 12 ? ` and ${gone.length - 12} more` : ""}`);
  return lines;
}
