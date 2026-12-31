/**
 * How steep a movement is at each of its keys. Between keys it is smooth twice over, but it never passes a key's value on the way
 * to the next: it is level at every peak, and at both ends unless it `loops`, where its end runs on into its start.
 */
export function slopes(times: ArrayLike<number>, values: ArrayLike<number>, loops = false): Float64Array {
  const n = times.length;
  const out = new Float64Array(n);
  if (n < 2) return out;
  const h = (i: number) => times[i + 1]! - times[i]!;
  const d = (i: number) => values[i + 1]! - values[i]!;
  // The keys that are not level: what is on each side, the way it goes there, and the steepest that passes no value.
  const free: { i: number; before: number; after: number; hp: number; hn: number; pull: number; way: number; most: number }[] = [];
  for (let i = 0; i < (loops ? n - 1 : n); i++) {
    const inside = i > 0 && i < n - 1;
    if (!inside && !loops) continue;
    const p = inside ? i - 1 : n - 2;
    const [hp, dp, hn, dn] = [h(p), d(p), h(i), d(i)];
    if (dp * dn > 0) free.push({ i, before: p, after: i + 1, hp, hn, pull: 3 * ((hn * dp) / hp + (hp * dn) / hn), way: Math.sign(dp), most: Math.min((3 * Math.abs(dp)) / hp, (3 * Math.abs(dn)) / hn) });
  }
  for (let round = 0; round < 500; round++) {
    let moved = 0;
    for (const { i, before, after, hp, hn, pull, way, most } of free) {
      const next = way * Math.min(Math.max((way * (pull - hn * out[before]! - hp * out[after]!)) / (2 * (hp + hn)), 0), most);
      moved = Math.max(moved, Math.abs(next - out[i]!));
      out[i] = next;
      if (i === 0) out[n - 1] = next;
    }
    if (moved < 1e-13) break;
  }
  return out;
}

/** The value at a time: along a curve with these slopes at its keys, or straight from key to key without them. */
export function along(times: ArrayLike<number>, values: ArrayLike<number>, t: number, steep?: ArrayLike<number>): number {
  const n = times.length;
  if (t <= times[0]!) return values[0]!;
  if (t >= times[n - 1]!) return values[n - 1]!;
  let k = 0;
  while (t >= times[k + 1]!) k++;
  const h = times[k + 1]! - times[k]!;
  const s = (t - times[k]!) / h;
  const [a, b] = [values[k]!, values[k + 1]!];
  if (!steep) return a + (b - a) * s;
  const [q, c] = [s * s, s * s * s];
  return (2 * c - 3 * q + 1) * a + (c - 2 * q + s) * h * steep[k]! + (3 * q - 2 * c) * b + (c - q) * h * steep[k + 1]!;
}

/** One eased value, sampled at any time. Share it between joints and sample later joints a little behind. */
export function timing(keys: readonly (readonly [time: number, value: number])[], { loop = false } = {}): (time: number) => number {
  if (!Array.isArray(keys) || keys.length < 2)
    throw new Error("timing: give at least two [time, value] pairs, as in timing([[0, 0], [1, 1]]).");
  const times = new Float64Array(keys.length), values = new Float64Array(keys.length);
  for (const [i, key] of keys.entries()) {
    if (!Array.isArray(key) || key.length !== 2 || !Number.isFinite(key[0]) || !Number.isFinite(key[1]))
      throw new Error(`timing: key ${i + 1} needs a finite time and value, as in [0.3, 1].`);
    if (i && key[0] <= times[i - 1]!)
      throw new Error(`timing: key ${i + 1} must come after ${times[i - 1]}. Give a hold two different times.`);
    times[i] = key[0];
    values[i] = key[1];
  }
  const start = times[0]!, end = times[times.length - 1]!, length = end - start;
  if (!Number.isFinite(length)) throw new Error("timing: the time span is too large. Bring the ends closer together.");
  if (loop && values[0] !== values[values.length - 1])
    throw new Error("timing: a loop must finish on the same value it starts with. Repeat the first value at the end.");
  const steep = slopes(times, values, loop);
  return (time) => {
    if (!Number.isFinite(time)) throw new Error("timing: sample at a finite time, as in beat(0.5).");
    if (loop && (time < start || time > end)) {
      const offset = Number.isFinite(time - start) ? (time - start) % length : ((time % length) - (start % length)) % length;
      time = (offset < 0 ? end : start) + offset;
    }
    return along(times, values, time, steep);
  };
}
