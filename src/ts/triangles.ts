import { call, SHARP, type Mesh } from "./kernel.ts";

// TRIANGLES in call.blood returns the old corner of each new corner, in face order.
const TRIANGLES = 42;

/** Give the kernel's triangles their faces' layers. Only original edges can carry a sharp mark. */
export function triangulated(m: Mesh): Mesh {
  if (m.corners.length === 3 * (m.starts.length - 1)) return m;
  const order = call(TRIANGLES, [], [0], [{ ...m, layers: [] }]).i;
  const starts = Int32Array.from({ length: order.length / 3 + 1 }, (_, i) => i * 3);
  const corners = order.map((c) => m.corners[c]!);
  const faces = new Int32Array(order.length / 3);
  let face = 0;
  for (let t = 0; t < faces.length; t++) {
    while (order[t * 3]! >= m.starts[face + 1]!) face++;
    faces[t] = face;
  }
  const layers = m.layers.map((layer) => {
    if (layer.on === 0) return layer;
    const source = layer.on === 1 ? faces : order;
    const { width } = layer;
    const data = new Float64Array(source.length * width);
    for (let i = 0; i < source.length; i++) {
      const c = source[i]!;
      if (layer.id === SHARP) {
        const f = faces[Math.floor(i / 3)]!;
        const next = c + 1 === m.starts[f + 1] ? m.starts[f] : c + 1;
        if (order[i % 3 === 2 ? i - 2 : i + 1] !== next) continue;
      }
      for (let k = 0; k < width; k++) data[i * width + k] = layer.data[c * width + k]!;
    }
    return { ...layer, data };
  });
  return { co: m.co, starts, corners, layers };
}
