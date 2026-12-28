import type { Moving } from "./motion.ts";
import type { Shape } from "./shape.ts";

type Now = { name: string; shape: Shape }[];

const figure = (motion: Moving) => [...motion.went.keys()].some((k) => k.startsWith("\0"));

/** Where a figure hangs in the air between two stands: how high at most, and from when to when. Who jumps for t seconds comes g·t²/8 high,
 * so what stays a quarter below that, and near the ground, is no jump: something let go of the ground before the next thing landed. */
export function hanging(motion: Moving, clip: string, moments: Now[], ground: number, size: number, posed: (at: number) => Now): { by: number; from: number; to: number } | undefined {
  if (!figure(motion)) return undefined;
  const step = motion.long(clip) / moments.length;
  const over = (now: Now) => Math.min(...now.map((p) => p.shape.bounds.low[1])) - ground;
  const free = size * 0.01;
  const high = moments.map(over);
  // The moment between two looks, one on the ground and one off it, at which it lets go or lands.
  const edge = (on: number, off: number) => {
    for (let k = 0; k < 4; k++) {
      const half = (on + off) / 2;
      if (over(posed(half)) > free) off = half;
      else on = half;
    }
    return off;
  };
  for (let k = 1; k < high.length; k++) {
    if (high[k]! <= free || high[k - 1]! > free) continue;
    let end = k;
    while (end < high.length && high[end]! > free) end++;
    if (end === high.length) return undefined;
    const by = Math.max(...high.slice(k, end));
    const [from, to] = [edge((k - 1) * step, k * step), edge(end * step, (end - 1) * step)];
    if (by < size * 0.05 && by < (0.25 * 9.81 * (to - from) ** 2) / 8) return { by, from, to };
  }
  return undefined;
}

/** How fast the feet of a walk or a run in place go over the ground while they stand on it, in metres a second: the speed at which a game has
 * to move the figure, or they slide. Half of what stands between two looks goes faster, and half slower. `moments` are evenly spread over the clip. */
export function pace(motion: Moving, clip: string, moments: Now[], ground: number, size: number): number | undefined {
  if (!figure(motion)) return undefined;
  const step = motion.long(clip) / moments.length;
  const speeds: number[] = [];
  for (let k = 0; k < moments.length; k++) {
    const next = moments[(k + 1) % moments.length]!;
    moments[k]!.forEach(({ shape }, i) => {
      const [a, b] = [shape.mesh.co, next[i]!.shape.mesh.co];
      for (let v = 0; v < a.length; v += 3)
        if (Math.max(a[v + 1]!, b[v + 1]!) < ground + size * 0.006) speeds.push(Math.hypot(b[v]! - a[v]!, b[v + 2]! - a[v + 2]!) / step);
    });
  }
  return speeds.length ? speeds.sort((p, q) => p - q)[speeds.length >> 1] : undefined;
}

/** The part of a figure that slides over the ground while it stands on it, how far, and from when to when. A foot that carries weight stays
 * where it is, or it steps. In a loop a walk goes nowhere, so its feet have to slide, and nothing is said. `moments` are evenly spread
 * over the clip. */
export function sliding(motion: Moving, clip: string, moments: Now[], ground: number, size: number, posed: (at: number) => Now): { part: string; by: number; from: number; to: number } | undefined {
  if (!figure(motion) || motion.clips.find((c) => c.name === clip)!.loop) return undefined;
  const long = motion.long(clip);
  const step = long / moments.length;
  const stands = (y: number) => y < ground + size * 0.006;
  const far = (a: Shape, b: Shape, v: number) => Math.hypot(b.mesh.co[v]! - a.mesh.co[v]!, b.mesh.co[v + 2]! - a.mesh.co[v + 2]!);
  let worst: { i: number; v: number; by: number; from: number; to: number } | undefined;
  moments[0]!.forEach((_, i) => {
    const each = moments.map((m) => m[i]!.shape);
    const count = each[0]!.mesh.co.length;
    for (let v = 0; v < count; v += 3) {
      let from = -1;
      for (let k = 0; k < each.length; k++) {
        if (!stands(each[k]!.mesh.co[v + 1]!)) from = -1;
        else if (from < 0) from = k;
        else {
          const by = far(each[from]!, each[k]!, v);
          if (by > size * 0.05 && by > (worst?.by ?? 0)) worst = { i, v, by, from, to: k };
        }
      }
    }
  });
  if (!worst) return undefined;
  // Between two looks a foot can lift and come down again, which is a step.
  const { i, v, by, from, to } = worst;
  for (let k = from; k < to; k++)
    for (const part of [0.25, 0.5, 0.75]) if (posed((k + part) * step)[i]!.shape.mesh.co[v + 1]! > ground + size * 0.012) return undefined;
  return { part: moments[0]![i]!.name, by, from: from * step, to: to * step };
}
