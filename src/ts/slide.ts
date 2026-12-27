import type { Moving } from "./motion.ts";
import type { Shape } from "./shape.ts";

type Now = { name: string; shape: Shape }[];

/** The part of a figure that slides over the ground while it stands on it, how far, and from when to when. A foot that carries weight stays
 * where it is, or it steps. In a loop a walk goes nowhere, so its feet have to slide, and nothing is said. `moments` are evenly spread
 * over the clip. */
export function sliding(motion: Moving, clip: string, moments: Now[], ground: number, size: number, posed: (at: number) => Now): { part: string; by: number; from: number; to: number } | undefined {
  const figure = [...motion.went.keys()].some((k) => k.startsWith("\0"));
  if (!figure || motion.clips.find((c) => c.name === clip)!.loop) return undefined;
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
