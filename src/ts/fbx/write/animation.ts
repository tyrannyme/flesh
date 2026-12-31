import { Quaternion } from "../math.js";
import { maths } from "../../kernel.ts";
import { Scene, field, int, properties, property, section } from "./binary.ts";
import type { Part } from "./geometry.ts";
import type { Input } from "./input.ts";

const atan2 = maths("atan2");

// FBX rotation order 0 is extrinsic XYZ. Use atan2 for pitch as well:
// asin loses precision near a quarter turn. Pick the equivalent Euler
// triple closest to the last key so an angle can pass through 180 degrees.
export function angles(q: Quaternion, previous?: number[]) {
  const { x, y, z, w } = q.normalize();
  const deg = 180 / Math.PI;
  const a = 2 * (w * x + y * z),
    b = 1 - 2 * (x * x + y * y);
  const pitch = atan2(2 * (w * y - z * x), Math.sqrt(a * a + b * b)) * deg;
  const lock = Math.abs(pitch) > 89.999999;
  const roll = lock ? (previous?.[0] ?? 0) : atan2(a, b) * deg;
  const yaw = lock
    ? 2 * atan2(z, w) * deg + Math.sign(pitch) * roll
    : atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)) * deg;
  const first = [roll, pitch, yaw];
  if (!previous) return first;
  const near = (v: number, i: number) => v + 360 * Math.round((previous[i]! - v) / 360);
  const distance = (v: number[]) => v.reduce((sum, a, i) => sum + (a - previous[i]!) ** 2, 0);
  const one = first.map(near),
    two = [roll + 180, 180 - pitch, yaw + 180].map(near);
  return distance(one) <= distance(two) ? one : two;
}

// FBX 7.4 KTime, also used by FBXLoader.
const ticks = (time: number) => {
  const value = BigInt(Math.round(time * 46186158000));
  if (value > 0x7fffffffffffffffn) throw new Error("This clip is too long for FBX time.");
  return value;
};

function keys(
  times: Float64Array,
  data: Float64Array,
  width: number,
  mode: string,
  rotate: boolean,
) {
  const cubic = mode === "CUBICSPLINE",
    step = mode === "STEP";
  if (!cubic && !step && mode !== "LINEAR") throw new Error(`Unknown interpolation ${mode}.`);
  const stride = width * (cubic ? 3 : 1);
  if (data.length !== times.length * stride)
    throw new Error("The number of keys and values differs.");
  const at = (i: number) =>
    Array.from(
      data.subarray(i * stride + (cubic ? width : 0), i * stride + (cubic ? width : 0) + width),
    );
  const seconds: number[] = [],
    values: number[][] = [];
  const append = (time: number, value: number[]) => {
    if (!value.every((v) => Number.isFinite(Math.fround(v))))
      throw new Error("Use finite key values.");
    seconds.push(time);
    values.push(value);
  };
  const convert = (v: number[], previous?: number[]) =>
    rotate ? angles(new Quaternion().fromArray(v), previous) : v;
  if (times[0]! < 0) throw new Error("A clip must start at or after zero.");
  append(0, convert(at(0)));
  if (times[0]! > 0) append(times[0]!, values[0]!);
  for (let i = 1; i < times.length; i++) {
    const t0 = times[i - 1]!,
      t1 = times[i]!,
      dt = t1 - t0;
    if (dt <= 0) throw new Error("Key times must increase.");
    const a = at(i - 1),
      b = at(i);
    const start = values.at(-1)!;
    if (step) {
      // Linear-only readers need a hold key. Keep it more than 0.01 frame
      // from the next key at 24 fps, or Blender merges the two on import.
      const before = Math.fround(t1 - Math.min(0.0005, dt / 2));
      if (before > t0 && before < t1) append(before, start);
      append(t1, convert(b, start));
    } else if (!rotate && !cubic) append(t1, b);
    else {
      // glTF 2.0 Appendix C. Evaluate cubic Hermite splines before
      // normalizing a quaternion. LINEAR rotations follow the shorter arc.
      const sample = (u: number, previous: number[]) => {
        if (!cubic)
          return angles(
            new Quaternion().fromArray(a).slerp(new Quaternion().fromArray(b), u),
            previous,
          );
        const v = 1 - u;
        return convert(
          a.map(
            (p, k) =>
              v * v * ((1 + 2 * u) * p + dt * u * data[i * stride - width + k]!) +
              u * u * ((1 + 2 * v) * b[k]! - dt * v * data[i * stride + k]!),
          ),
          previous,
        );
      };
      // Bound the error of linear FBX segments, including S-curves whose
      // midpoint alone would look exactly linear.
      const refine = (lo: number, hi: number, left: number[], depth: number) => {
        const right = sample(hi, left);
        // Blender merges keys within 0.01 frame, shifting even the original
        // scale keys on the same bone. Leave that much room on either side
        // of a new key at 24 fps. Short arcs also keep its component-wise
        // quaternion interpolation close to glTF's spherical interpolation.
        const split =
          depth < 14 &&
          dt * (hi - lo) * 24 > 0.021 &&
          ((rotate && right.some((v, k) => Math.abs(v - left[k]!) > 3)) ||
            [0.25, 0.5, 0.75].some((f) =>
              sample(lo + (hi - lo) * f, left).some(
                (v, k) =>
                  Math.abs(v - left[k]! * (1 - f) - right[k]! * f) > (rotate ? 0.001 : 0.00001),
              ),
            ));
        if (split) {
          const mid = (lo + hi) / 2;
          refine(lo, mid, left, depth + 1);
          refine(mid, hi, values.at(-1)!, depth + 1);
        } else append(t0 + dt * hi, right);
      };
      refine(0, 1, start, 0);
    }
  }
  return { seconds, values, step };
}

const paths: Record<string, [string, string, number]> = {
  translation: ["T", "Lcl Translation", 3],
  rotation: ["R", "Lcl Rotation", 4],
  scale: ["S", "Lcl Scaling", 3],
  weights: ["DeformPercent", "DeformPercent", 1],
};

export function animations(scene: Scene, input: Input, parts: Map<number, Part>) {
  const clips: string[] = [];
  for (const [i, animation] of (input.model.animations ?? []).entries()) {
    const name = animation.name || `Animation ${i + 1}`;
    const channels = animation.channels.map(({ sampler, target }) => {
      const part = parts.get(target.node);
      const path = Object.hasOwn(paths, target.path) ? paths[target.path] : undefined;
      try {
        if (!part || !path) throw new Error("Use a part, joint or morph in the exported scene.");
        const { input: time, output, interpolation = "LINEAR" } = animation.samplers[sampler]!;
        const morph = target.path === "weights";
        const width = morph ? part.shapes.length : path[2];
        if (!width) throw new Error("The mesh has no morph targets.");
        const track = keys(
          input.read(time, 1),
          input.read(output, path[2]),
          width,
          interpolation,
          target.path === "rotation",
        );
        return { track, part, path, morph };
      } catch (error) {
        throw new Error(
          `${name}, ${part?.name ?? "node " + target.node} ${target.path}: ${(error as Error).message}`,
        );
      }
    });
    if (!channels.length || clips.includes(name))
      throw new Error(`${name}: Give each clip a different name and at least one channel.`);
    const duration = Math.max(...channels.map(({ track }) => track.seconds.at(-1)!));
    scene.durations.push(duration);
    const stop = ticks(duration);
    const stack = scene.object(
      "AnimationStack",
      name,
      "",
      properties(
        property("LocalStart", "KTime", 0n),
        property("LocalStop", "KTime", stop),
        property("ReferenceStart", "KTime", 0n),
        property("ReferenceStop", "KTime", stop),
        field("P", "loop", "bool", "", "U", int(Number(animation.extras?.loop === true))),
      ),
    );
    const layer = scene.object("AnimationLayer", name, "", properties());
    scene.connect(layer, stack);
    scene.takes.push(
      section(
        "Take",
        [
          field("FileName", `take-${i + 1}.tak`),
          field("LocalTime", 0n, stop),
          field("ReferenceTime", 0n, stop),
        ],
        name,
      ),
    );
    if (stop > scene.stop) scene.stop = stop;
    for (const {
      track,
      part,
      path: [kind, slot],
      morph,
    } of channels) {
      const times = BigInt64Array.from(track.seconds, ticks);
      for (const [targetIndex, id] of (morph ? part.shapes : [part.id]).entries()) {
        const axes = morph ? ["DeformPercent"] : ["X", "Y", "Z"];
        const data = axes.map((_, axis) =>
          Float32Array.from(track.values, (v) => (morph ? 100 * v[targetIndex]! : v[axis]!)),
        );
        const node = scene.object(
          "AnimationCurveNode",
          kind,
          "",
          properties(...axes.map((axis, j) => property("d|" + axis, "Number", data[j]![0]!))),
        );
        scene.connect(node, layer);
        scene.connect(node, id, slot);
        for (const [j, values] of data.entries()) {
          const curve = scene.object(
            "AnimationCurve",
            "",
            "",
            field("Default", values[0]!),
            field("KeyVer", int(4008)),
            field("KeyTime", times),
            field("KeyValueFloat", values),
            field("KeyAttrFlags", new Int32Array([track.step ? 2 : 4])),
            field("KeyAttrDataFloat", new Float32Array(4)),
            field("KeyAttrRefCount", new Int32Array([times.length])),
          );
          scene.connect(curve, node, "d|" + axes[j]);
        }
      }
    }
    clips.push(name);
  }
  return clips.sort();
}
