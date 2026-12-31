import type { RecordNode } from "./fbx-tree.ts";
import { check } from "./glb.ts";

// FBX SDK KTime, and the interpolation and tangent flags described by ufbx.
// Each attribute record describes the right tangent and the next left tangent.
// FBX header 1004 added an opt-in time base (ufbx, TCDefinition).
export function ticksPerSecond(root: RecordNode) {
  const header = root.get("FBXHeaderExtension");
  const code = header?.get("OtherFlags")?.text("TCDefinition");
  return Number(header?.text("FBXHeaderVersion")) >= 1004 && code && code !== "127"
    ? 141120000
    : 46186158000;
}
type Key = {
  time: number;
  value: number;
  flags: number;
  right: number;
  left: number;
  w0: number;
  w1: number;
};
const invalid = "Damaged FBX animation curve.";
function keys(node: RecordNode, ascii: boolean, ticks: number) {
  const time = node.numbers("KeyTime"),
    values = node.numbers("KeyValueFloat");
  const flags = node.numbers("KeyAttrFlags"),
    data = node.numbers("KeyAttrDataFloat"),
    runs = node.numbers("KeyAttrRefCount");
  const bits = new DataView(new ArrayBuffer(4));
  function float(n: number) {
    if (!ascii) return n;
    bits.setInt32(0, n);
    return bits.getFloat32(0);
  }
  function integer(n: number) {
    if (ascii) return n;
    bits.setFloat32(0, n);
    return bits.getInt32(0);
  }
  check(time.length === values.length && time.length <= 500000, invalid);
  if (runs.length)
    check(
      runs.length === flags.length &&
        runs.every((n) => Number.isInteger(n) && n > 0) &&
        runs.reduce((a, b) => a + b, 0) === time.length,
      invalid,
    );
  let group = 0,
    end = runs[0] ?? 1;
  return time.map((t, i) => {
    if (i === end) {
      group++;
      end += runs[group] ?? 1;
    }
    const attr = flags[group] ?? 4,
      at = 4 * group;
    const weights = integer(data[at + 2] ?? 0);
    return {
      time: t / ticks,
      value: values[i]!,
      flags: attr,
      right: float(data[at] ?? 0),
      left: float(data[at + 1] ?? 0),
      w0: attr & 0x1000000 ? (weights & 65535) / 10000 : 1 / 3,
      w1: attr & 0x2000000 ? (weights >>> 16) / 10000 : 1 / 3,
    };
  });
}

// Before 7.x the take holds channels directly. Binary encodes the letter
// tags as bytes. "a" carries both weights, "r" and "l" just one.
function legacy(node: RecordNode, ticks: number) {
  const data = node.get("Key")?.values ?? [],
    out: Key[] = [];
  let i = 0;
  const tag = () => {
    const c = data[i++];
    return typeof c === "number" ? String.fromCharCode(c) : String(c);
  };
  while (i < data.length) {
    check(out.length < 500000, invalid);
    const time = Number(data[i++]) / ticks,
      value = Number(data[i++]),
      mode = tag();
    let right = 0,
      left = 0,
      w0 = 1 / 3,
      w1 = 1 / 3,
      flags = 4;
    if (mode === "U") {
      flags = 8;
      const type = tag();
      if (type === "s" || type === "b" || type === "u") {
        right = Number(data[i++]);
        left = Number(data[i++]);
        const weights = tag();
        if (weights === "a" || weights === "l" || weights === "r") flags |= 0x3000000;
        if (weights === "a" || weights === "r") w0 = Number(data[i++]);
        if (weights === "a" || weights === "l") w1 = Number(data[i++]);
      } else flags |= 256;
    } else if (mode === "C") flags = tag() === "n" ? 258 : 2;
    else check(mode === "L", invalid);
    out.push({ time, value, flags, right, left, w0, w1 });
  }
  check(out.length === Number(node.text("KeyCount") || 0), invalid);
  return out;
}

function bezier(a: number, b: number, c: number, d: number, t: number) {
  const s = 1 - t;
  return s * s * s * a + 3 * s * t * (s * b + t * c) + t * t * t * d;
}

export function curve(node: RecordNode, ascii: boolean, ticks: number, old = false) {
  const list = old ? legacy(node, ticks) : keys(node, ascii, ticks);
  if (!list.length) return;
  check(
    list.every(
      (k, i) =>
        Number.isFinite(k.time) && Number.isFinite(k.value) && (!i || k.time > list[i - 1]!.time),
    ),
    invalid,
  );
  function slope(i: number) {
    const prev = list[i - 1],
      key = list[i]!,
      next = list[i + 1];
    if (!prev || !next) return 0;
    const a = (key.value - prev.value) / (key.time - prev.time),
      b = (next.value - key.value) / (next.time - key.time);
    if (a * b <= 0) return 0;
    const s = (next.value - prev.value) / (next.time - prev.time);
    return Math.sign(s) * Math.min(Math.abs(s), 3 * Math.abs(a), 3 * Math.abs(b));
  }
  function sample(time: number) {
    if (time <= list[0]!.time) return list[0]!.value;
    if (time >= list.at(-1)!.time) return list.at(-1)!.value;
    let lo = 0,
      hi = list.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (list[mid]!.time <= time) lo = mid;
      else hi = mid;
    }
    const a = list[lo]!,
      b = list[hi]!,
      duration = b.time - a.time;
    const u = (time - a.time) / duration;
    if (a.flags & 2) return a.flags & 256 && u > 0 ? b.value : a.value;
    if (!(a.flags & 8)) return a.value + u * (b.value - a.value);
    const right = a.flags & 256 ? slope(lo) : a.right,
      left = b.flags & 256 ? slope(hi) : a.left;
    let t = u;
    if (a.flags & 0x3000000) {
      let low = 0,
        high = 1;
      for (let j = 0; j < 24; j++) {
        t = (low + high) / 2;
        if (bezier(0, a.w0, 1 - a.w1, 1, t) < u) low = t;
        else high = t;
      }
    }
    return bezier(
      a.value,
      a.value + duration * a.w0 * right,
      b.value - duration * a.w1 * left,
      b.value,
      t,
    );
  }
  return { list, sample };
}
export type Curve = NonNullable<ReturnType<typeof curve>>;
