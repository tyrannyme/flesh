import type { Moving } from "./motion.ts";
import { call, op, WEIGHT } from "./kernel.ts";
import { join, type Point, type Shape } from "./shape.ts";

type Named = { name: string; shape: Shape }[];
/** What went into what, or out through what covered it, how far, at which of the moments, and where. */
interface Deep { a: string; b: string; out: boolean; by: number; k: number; at: Point }

/** Finds what goes through what while bones move a figure: gives the function that looks at the moments of a clip. */
export function piercing(motion: Moving, rest: Named, size: number): (moments: Named[]) => Deep[] {
  const bones = motion.skeletons[0]?.bones ?? [];
  // Points of one part that follow one bone most are a group. A bone is known by its path, so how far it is from another shows.
  const groups: { part: string; bone: string }[] = [];
  const of: number[] = [];
  const group = (part: string, bone: string) => {
    const had = groups.findIndex((g) => g.part === part && g.bone === bone);
    return had >= 0 ? had : groups.push({ part, bone }) - 1;
  };
  for (const { name, shape } of rest) {
    const node = motion.went.get(name) ?? name;
    const verts = shape.mesh.co.length / 3;
    const pull = partOf(motion.parts, node)?.mesh.layers.find((l) => l.id === WEIGHT);
    if (!pull) of.push(...new Array<number>(verts).fill(group(name, node.slice(0, Math.max(node.lastIndexOf("."), 0)))));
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
  const held = (part: string) => groups.filter((g) => g.part === part).map((g) => g.bone);
  const worn = (g: { part: string; bone: string }, by: string) =>
    g.part !== by && held(by).includes(g.bone) && [...held(g.part), ...held(by)].some((above) => above && g.bone.startsWith(`${above}.`));
  const wears = groups.flatMap((g) => groups.map((h) => (worn(g, h.part) ? 1 : 0)));
  if (!may.includes(1) && !wears.includes(1)) return () => [];
  const { mesh } = join(...rest.map((p) => p.shape));
  return (moments) => {
    const places = moments.flatMap((now) => now.map((p) => p.shape.mesh.co));
    const all = new Float64Array(places.reduce((n, p) => n + p.length, 0));
    places.reduce((at, p) => (all.set(p, at), at + p.length), 0);
    const numbers = new Float64Array(all.length + 2);
    numbers.set([size * 0.012, size * 0.06]);
    numbers.set(all, 2);
    const { f, i } = call(op.pierced, numbers, [groups.length, moments.length, of.length, ...of, ...wears, ...may], [{ ...mesh, layers: [] }]);
    const found = new Map<string, Deep>();
    for (let k = 0; k < i.length / 4; k++) {
      const [g, h] = [groups[i[k * 4 + 1]!]!, groups[i[k * 4 + 2]!]!];
      const same = g.part === h.part;
      const last = (path: string) => path.slice(path.lastIndexOf(".") + 1);
      const [a, b] = [`${g.part}${same ? ` at ${last(g.bone)}` : ""}`, same ? `itself at ${last(h.bone)}` : h.part];
      const out = i[k * 4] === 1;
      const key = [String(out), ...[g.part, h.part].sort()].join("\n");
      const by = f[k * 4]!;
      if (by > (found.get(key)?.by ?? 0)) found.set(key, { a, b, out, by, k: i[k * 4 + 3]!, at: [f[k * 4 + 1]!, f[k * 4 + 2]!, f[k * 4 + 3]!] });
    }
    return [...found.values()].sort((x, y) => y.by - x.by);
  };
}

function partOf(parts: Moving["parts"], path: string, above = ""): Shape | undefined {
  for (const p of parts) {
    if (above + p.name === path) return p.shape;
    if (path.startsWith(`${above + p.name}.`)) return partOf(p.parts, path, `${above + p.name}.`);
  }
  return undefined;
}
