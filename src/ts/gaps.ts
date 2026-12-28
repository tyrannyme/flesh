interface Box { low: readonly number[]; high: readonly number[] }

const gap = (a: Box, b: Box, axis: number) => Math.max(0, a.low[axis]! - b.high[axis]!, b.low[axis]! - a.high[axis]!);
export const between = (a: Box, b: Box) => Math.hypot(gap(a, b, 0), gap(a, b, 1), gap(a, b, 2));

/** Distance to the nearest other part. Stop as soon as one is within the tolerance. */
export function gaps(parts: Box[], tolerance: number): (i: number) => number {
  // Split the longest side in two. A row, a floor and a stack need different cuts.
  type Branch = { bounds: Box; axis: number; pivot: number; children: [Branch, Branch] } | { indices: number[] };
  function split(indices: number[]): Branch {
    if (indices.length <= 8) return { indices };
    const low = [Infinity, Infinity, Infinity];
    const high = [-Infinity, -Infinity, -Infinity];
    for (const i of indices) for (let a = 0; a < 3; a++) {
      low[a] = Math.min(low[a]!, parts[i]!.low[a]!);
      high[a] = Math.max(high[a]!, parts[i]!.high[a]!);
    }
    const spans = high.map((h, a) => h - low[a]!);
    const axis = spans.indexOf(Math.max(...spans));
    const middle = (i: number) => parts[i]!.low[axis]! + parts[i]!.high[axis]!;
    indices.sort((i, j) => middle(i) - middle(j));
    const half = indices.length >> 1;
    return { bounds: { low, high }, axis, pivot: middle(indices[half]!), children: [split(indices.slice(0, half)), split(indices.slice(half))] };
  }
  const root = split(parts.map((_, i) => i));
  return (i) => {
    const box = parts[i]!;
    let best = Infinity;
    function visit(node: Branch) {
      if ("indices" in node) {
        for (const j of node.indices) {
          if (j !== i) best = Math.min(best, between(box, parts[j]!));
          if (best <= tolerance) break;
        }
      } else {
        if (gap(box, node.bounds, 0) > best || gap(box, node.bounds, 1) > best || gap(box, node.bounds, 2) > best) return;
        const first = box.low[node.axis]! + box.high[node.axis]! < node.pivot ? 0 : 1;
        visit(node.children[first]);
        if (best > tolerance) visit(node.children[1 - first]!);
      }
    }
    visit(root);
    return best;
  };
}

export function standApart(parts: Box[], tolerance: number): boolean {
  const near = gaps(parts, tolerance);
  return parts.length > 1 && parts.every((_, i) => near(i) > tolerance);
}
