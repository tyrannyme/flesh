import type { Moving } from "./motion.ts";
import { call, op, WEIGHT } from "./kernel.ts";
import { length, plus } from "./spin.ts";
import { join, type Point, type Shape } from "./shape.ts";

type Named = { name: string; shape: Shape }[];
/** What went into what, or out through what covered it, how far, at which of the moments, and where. `bones` are those of the two. */
interface Deep { a: string; b: string; out: boolean; thigh: boolean; by: number; k: number; at: Point; bones: readonly [string, string]; tucked?: string }

/** Finds what goes through what while bones move a figure: gives the function that looks at the moments of a clip. */
export function piercing(motion: Moving, rest: Named, size: number): (moments: Named[], tucks?: readonly string[]) => Deep[] {
  const bones = motion.skeletons[0]?.bones ?? [];
  // Points of one part that follow one bone most are a group. A bone is known by its path, so how far it is from another shows.
  const groups: { part: string; bone: string; low?: true }[] = [];
  const of: number[] = [];
  const index = new Map<string, number>();
  const group = (part: string, bone: string, low?: true) => {
    const key = JSON.stringify([part, bone, low]);
    const had = index.get(key);
    if (had !== undefined) return had;
    index.set(key, groups.length);
    return groups.push(low ? { part, bone, low } : { part, bone }) - 1;
  };
  const shapes = new Map<string, Shape>();
  const visit = (parts: Moving["parts"], above: string) => {
    for (const p of parts) {
      const path = above + p.name;
      if (p.shape) shapes.set(path, p.shape);
      visit(p.parts, path + ".");
    }
  };
  visit(motion.parts, "");
  // What hangs on another part is held by the bone that holds that one.
  const holder = (node: string): string => {
    const above = node.slice(0, Math.max(node.lastIndexOf("."), 0));
    return above && shapes.has(above) ? holder(above) : above;
  };
  for (const { name, shape } of rest) {
    const node = motion.went.get(name) ?? name;
    const verts = shape.mesh.co.length / 3;
    const pull = shapes.get(node)?.mesh.layers.find((l) => l.id === WEIGHT);
    if (!pull) of.push(...new Array<number>(verts).fill(group(name, holder(node))));
    else {
      const known = bones.map((b) => ({ b, id: -1 }));
      for (let v = 0; v < verts; v++) {
        let most = 0;
        for (let k = 1; k < bones.length; k++) if (pull.data[v * pull.width + k]! > pull.data[v * pull.width + most]!) most = k;
        const one = known[most]!;
        of.push(one.id < 0 ? (one.id = group(name, one.b)) : one.id);
      }
    }
  }
  // The lower part of a thigh is a group of its own. Its top is sunk into the trunk, and what covers the rest of it is a tunic or a skirt.
  for (const { upper } of motion.body?.legs ?? []) {
    const thigh = motion.body!.bones[upper];
    if (!thigh) continue;
    const long = length(plus(thigh.to, thigh.from, -1));
    let v = 0;
    for (const { shape: { mesh: { co } } } of rest) {
      for (let k = 0; k < co.length; k += 3, v++) {
        const g = groups[of[v]!]!;
        if (g.bone.slice(g.bone.lastIndexOf(".") + 1) === thigh.name && length(plus([co[k]!, co[k + 1]!, co[k + 2]!], thigh.from, -1)) > long * 0.3) of[v] = group(g.part, g.bone, true);
      }
    }
  }
  // No two limbs, and no cloth that could share a bone. This includes any
  // number of rigid parts at the root, or all on a single carrier.
  if (new Set(groups.map((g) => g.bone).filter(Boolean)).size < 2) return () => [];
  const apart = (a: string, b: string) => {
    const [p, q] = [a.split("."), b.split(".")];
    let same = 0;
    while (same < p.length && same < q.length && p[same] === q[same]) same++;
    return p.length + q.length - 2 * same;
  };
  // A limb may press into what it hangs on.
  const may = groups.flatMap((g) => groups.map((h) => (g.bone && h.bone && apart(g.bone, h.bone) >= 2 ? 1 : 0)));
  // A limb wears what bends with the same bone, as a sleeve does. That bone hangs on another that moves one of them, too: a leg and the
  // trunk it hangs on share the trunk's bone, and neither wears the other.
  const holders = new Map<string, string[]>();
  for (const { part, bone } of groups) {
    if (!holders.has(part)) holders.set(part, []);
    holders.get(part)!.push(bone);
  }
  const held = (part: string) => holders.get(part)!;
  const worn = (g: (typeof groups)[number], by: string) => {
    if (g.part === by) return false;
    const has = held(by);
    return has.includes(g.bone) && [...held(g.part), ...has].some((above) => above && g.bone.startsWith(`${above}.`));
  };
  const wears = groups.flatMap((g) => groups.map((h) => (worn(g, h.part) ? 1 : 0)));
  const under = groups.flatMap((g) => groups.map((h) => (g.low && g.part !== h.part && !held(h.part).includes(g.bone) && held(h.part).some((above) => above && g.bone.startsWith(`${above}.`)) ? 1 : 0)));
  if (!may.includes(1) && !wears.includes(1) && !under.includes(1)) return () => [];
  const { mesh } = join(...rest.map((p) => p.shape));
  // What a clip tucks away goes with all that hangs on it.
  const tuck = (g: (typeof groups)[number], tucks: readonly string[]) => tucks.find((t) => g.part === t || g.part.startsWith(`${t}.`) || g.bone.split(".").includes(t));
  return (moments, tucks = []) => {
    // A tie goes to the first time the clip reached that pose.
    const poses = [...new Set(moments)];
    const times = poses.map((p) => moments.indexOf(p));
    const places = poses.flatMap((now) => now.map((p) => p.shape.mesh.co));
    const all = new Float64Array(places.reduce((n, p) => n + p.length, 0));
    places.reduce((at, p) => (all.set(p, at), at + p.length), 0);
    const look = (least: number, wears: number[], may: number[]) => {
      const numbers = new Float64Array(all.length + 2);
      numbers.set([size * least, size * 0.06]);
      numbers.set(all, 2);
      return call(op.pierced, numbers, [groups.length, poses.length, of.length, ...of, ...wears, ...may], [{ ...mesh, layers: [] }]);
    };
    const looked = [look(0.012, wears, may)];
    // A thigh that swings against a skirt cuts it open from the hem up, and shows long before it is deep.
    if (under.includes(1)) looked.push(look(0.003, under, under.map(() => 0)));
    const [f, i] = [looked.flatMap((l) => [...l.f]), looked.flatMap((l) => [...l.i])];
    const found = new Map<string, Deep>();
    for (let k = 0; k < i.length / 4; k++) {
      const [g, h] = [groups[i[k * 4 + 1]!]!, groups[i[k * 4 + 2]!]!];
      const same = g.part === h.part;
      const last = (path: string) => path.slice(path.lastIndexOf(".") + 1);
      const [a, b] = [`${g.part}${same ? ` at ${last(g.bone)}` : ""}`, same ? `itself at ${last(h.bone)}` : h.part];
      const out = i[k * 4] === 1;
      const tucked = out ? undefined : tuck(g, tucks) ?? tuck(h, tucks);
      // Of what comes out through a sleeve the worst says it all. What goes in is told for each two bones: each is a limb to move, or to tuck away.
      const bones = [last(g.bone), last(h.bone)] as const;
      const key = [String(out), tucked ?? "", ...(out ? [g.part, h.part] : [`${g.part}\t${bones[0]}`, `${h.part}\t${bones[1]}`]).sort()].join("\n");
      const by = f[k * 4]!;
      if (by > (found.get(key)?.by ?? 0)) found.set(key, { a, b, out, thigh: under[i[k * 4 + 1]! * groups.length + i[k * 4 + 2]!] === 1, by, k: times[i[k * 4 + 3]!]!, at: [f[k * 4 + 1]!, f[k * 4 + 2]!, f[k * 4 + 3]!], bones, ...(tucked !== undefined && { tucked }) });
    }
    return [...found.values()].sort((x, y) => y.by - x.by);
  };
}
