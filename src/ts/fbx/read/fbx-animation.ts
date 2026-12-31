import { Quaternion, Vector3 } from "../math.js";
import { type Curve, curve, ticksPerSecond } from "./fbx-curve.ts";
import { type Shape, weightAt } from "./fbx-deform.ts";
import type { Fbx, FbxObject } from "./fbx-tree.ts";
import { localTransform, inherited, type Inheritance } from "./fbx-transform.ts";
import { check, Glb } from "./glb.ts";

const properties = ["Lcl Translation", "Lcl Rotation", "Lcl Scaling"];
type Track = {
  component: number;
  curve: Curve;
  weight?: number | Curve;
  add?: boolean;
  multiply?: boolean;
};
type Take = { name: string; loop: boolean; start: number; stop: number; tracks: Map<FbxObject, Track[]> };
const large = "Too many FBX animation keys. Export shorter takes.";
function takes(scene: Fbx, shapes: Map<FbxObject, Shape[]>, leftOut: Set<string>) {
  const ticks = ticksPerSecond(scene.root);
  const output: Take[] = [];
  let work = 0;
  const spend = (n: number) => {
    work += n;
    check(work <= 2000000, large);
  };
  function take(name: string, start: number, stop: number, loop = false) {
    const tracks = new Map<FbxObject, Track[]>();
    output.push({ name, loop, start: start / ticks, stop: stop / ticks, tracks });
    return (m: FbxObject, track: Track) => {
      spend(track.curve.list.length);
      if (!tracks.has(m)) tracks.set(m, []);
      tracks.get(m)!.push(track);
    };
  }
  const stacks = scene.all("AnimationStack");
  if (!stacks.length) {
    for (const t of scene.root.get("Takes")?.all("Take") ?? []) {
      const [start, stop] = t.numbers("LocalTime");
      const add = take(String(t.values[0]), start ?? 0, stop ?? 0);
      for (const model of t.all("Model")) {
        const target = scene.objects.get(String(model.values[0]));
        if (!target) continue;
        for (const channel of model.all("Channel")) {
          if (channel.values[0] === "Transform") {
            for (const group of channel.all("Channel"))
              for (const axis of group.all("Channel")) {
                const n = "TRS".indexOf(String(group.values[0])),
                  i = "XYZ".indexOf(String(axis.values[0]));
                const c = curve(axis, scene.isAscii, ticks, true);
                if (c && n >= 0 && i >= 0) add(target, { component: n * 3 + i, curve: c });
              }
          } else {
            const shape = shapes.get(target)?.find((s) => s.name === channel.values[0]);
            const c = curve(channel, scene.isAscii, ticks, true);
            if (shape && c) add(shape.channel, { component: 0, curve: c });
          }
        }
      }
    }
    return output;
  }
  const targets = new Map<FbxObject, { object: FbxObject; property: string }[]>();
  for (const object of scene.objects.values())
    for (const link of object.links) {
      if (link.object.key !== "AnimationCurveNode" || !link.property) continue;
      if (!targets.has(link.object)) targets.set(link.object, []);
      targets.get(link.object)!.push({ object, property: link.property });
    }
  const curves = new Map<FbxObject, Curve | undefined>();
  function read(c: FbxObject) {
    if (!curves.has(c)) {
      spend(c.get("KeyTime")?.values.length ?? 0);
      curves.set(c, curve(c, scene.isAscii, ticks));
    }
    return curves.get(c);
  }
  for (const stack of stacks) {
    const add = take(stack.name, stack.number("LocalStart"), stack.number("LocalStop"), stack.number("loop") === 1);
    const layers = stack.connected("AnimationLayer");
    for (const [i, layer] of layers.entries()) {
      if (layer.number("Mute")) continue;
      spend(layer.links.length);
      const channels = layer.connected("AnimationCurveNode");
      const weight = layer.links
        .find((l) => l.property === "Weight")
        ?.object.connected("AnimationCurve")[0];
      const strength = weight ? read(weight) : undefined;
      for (const channel of channels) {
        const links = targets.get(channel) ?? [];
        spend(links.length * (1 + channel.links.length));
        for (const { object, property } of links) {
          const prop = properties.indexOf(property);
          if (prop === -1 && property !== "DeformPercent") {
            if (property !== "Weight") leftOut.add("Animation of " + property + " is unsupported.");
            continue;
          }
          const components = new Map<number, Curve>();
          for (const { object: c, property: axis } of channel.links) {
            if (c.key !== "AnimationCurve") continue;
            const data = read(c),
              component = prop < 0 ? 0 : "XYZ".indexOf(axis.slice(-1));
            if (data && component >= 0) components.set(component, data);
          }
          // A layer can supply an unkeyed axis. Its value belongs to this
          // layer and can differ from the final pose stored on the model.
          if (prop >= 0 && layers.length > 1)
            for (const [axis, key] of ["d|X", "d|Y", "d|Z"].entries()) {
              if (components.has(axis) || !channel.properties.has(key)) continue;
              const value = channel.number(key);
              components.set(axis, { list: [], sample: () => value });
            }
          for (const [axis, data] of components) {
            add(object, {
              component: prop < 0 ? 0 : 3 * prop + axis,
              curve: data,
              ...(i
                ? {
                    weight: strength ?? layer.number("Weight", 100),
                    add: layer.number("BlendMode") === 0,
                    multiply: prop === 2 && layer.number("ScaleAccumulationMode") === 0,
                  }
                : {}),
            });
          }
        }
      }
    }
  }
  return output;
}

function evaluate(track: Track, time: number, base: number) {
  const value = track.curve.sample(time);
  if (track.weight === undefined) return value;
  const mix = (typeof track.weight === "number" ? track.weight : track.weight.sample(time)) / 100;
  if (!track.add) return base + (value - base) * mix;
  return track.multiply ? base * (1 + (value - 1) * mix) : base + value * mix;
}

export function animations(
  scene: Fbx,
  glb: Glb,
  nodes: Map<FbxObject, number>,
  shapes: Map<FbxObject, Shape[]>,
  { pivot, sources }: Inheritance,
) {
  const clips: string[] = [];
  let budget = 6000000;
  for (const take of takes(scene, shapes, glb.leftOut)) {
    budget -= sources.size + shapes.size;
    check(budget >= 0, large);
    if (!take.tracks.size) continue;
    let { start, stop } = take;
    if (stop <= start) {
      start = Infinity;
      stop = -Infinity;
      for (const group of take.tracks.values())
        for (const { curve } of group) {
          if (!curve.list.length) continue;
          start = Math.min(start, curve.list[0]!.time);
          stop = Math.max(stop, curve.list.at(-1)!.time);
        }
    }
    if (start === Infinity) continue;
    const duration = stop - start;
    check(Number.isFinite(duration) && duration >= 0 && duration <= 36000, large);
    const channels: object[] = [],
      samplers: object[] = [];
    // Keep exact key times. Bake the curved portions, full turns and motion
    // around pivots, which glTF's independent TRS tracks cannot express.
    function timeline(tracks: Track[], width: number, bake = false) {
      // Deduplicate as float32, but evaluate at the original time. Rounding
      // a step key down before sampling would select the previous pose.
      const times = new Map<number, number>([
        [0, 0],
        [Math.fround(duration), duration],
      ]);
      function insert(t: number) {
        const rounded = Math.fround(t);
        if (t > 0 && t < duration && !times.has(rounded)) times.set(rounded, t);
      }
      for (const track of tracks) {
        for (const [i, k] of track.curve.list.entries()) {
          const t = k.time - start;
          if (t >= 0 && t <= duration) times.set(Math.fround(t), t);
          if (k.flags & 2) {
            const side =
              k.flags & 256 ? t + 1e-6 : (track.curve.list[i + 1]?.time ?? k.time) - start - 1e-6;
            insert(side);
          }
          if (
            k.flags & 8 ||
            (track.component >= 3 && track.component < 6) ||
            track.weight !== undefined
          )
            bake = true;
        }
      }
      const steps = bake ? Math.ceil(duration * 120) : 0;
      budget -= (times.size + steps) * Math.max(width, tracks.length);
      check(budget >= 0, large);
      for (let i = 1; i < steps; i++) insert(i / 120);
      return [...times.values()].sort((a, b) => a - b);
    }
    function write(node: number, path: string, times: number[], values: number[]) {
      const width = values.length / times.length;
      const constant = values.every((v, i) => i < width || v === values[i % width]);
      const input = glb.data(
        constant && times.length > 1 ? [0, times.at(-1)!] : times,
        "SCALAR",
        "time",
      );
      const output = glb.data(
        constant ? values.slice(0, 2 * width) : values,
        path === "weights" ? "SCALAR" : path === "rotation" ? "VEC4" : "VEC3",
        "other",
      );
      channels.push({ target: { node, path }, sampler: samplers.push({ input, output }) - 1 });
    }
    const moving = new Set(take.tracks.keys());
    const scales = new Map<FbxObject, Track[]>();
    for (const [model, tracks] of take.tracks)
      scales.set(
        model,
        tracks.filter((track) => track.component >= 6),
      );
    for (const [model, chain] of sources) {
      budget -= chain.length;
      check(budget >= 0, large);
      if (chain.some((p) => scales.get(p)?.length)) moving.add(model);
    }
    for (const model of moving) {
      const tracks = take.tracks.get(model) ?? [];
      const chain = sources.get(model) ?? [];
      const scaleTracks = chain.flatMap((p) => scales.get(p) ?? []);
      const index = nodes.get(model);
      if (index === undefined) continue;
      const local = localTransform(model),
        times = timeline([...tracks, ...scaleTracks], 10 + chain.length);
      const p: number[] = [],
        r: number[] = [],
        s: number[] = [];
      let previous: Quaternion | undefined;
      for (const t of times) {
        const v = local.defaults.map((a) => a.slice());
        for (const track of tracks) {
          const row = v[Math.floor(track.component / 3)]!,
            axis = track.component % 3;
          row[axis] = evaluate(track, start + t, row[axis]!);
        }
        const { position, q, scale } = inherited(model, chain, local.evaluate(v), (parent) => {
          const values = parent.vector("Lcl Scaling", 1);
          for (const track of scales.get(parent) ?? []) {
            const i = track.component - 6;
            values[i] = evaluate(track, start + t, values[i]!);
          }
          return new Vector3(...values);
        });
        if (previous && q.dot(previous) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
        previous = q;
        p.push(...position.toArray());
        r.push(...q.toArray());
        s.push(...scale.toArray());
      }
      write(pivot.get(model) ?? index, "translation", times, p);
      write(pivot.get(model) ?? index, "rotation", times, r);
      write(index, "scale", times, s);
    }
    for (const [model, parts] of shapes) {
      const tracks: Track[] = [];
      for (const p of parts) {
        const related = take.tracks.get(p.channel) ?? [];
        budget -= 1 + related.length;
        check(budget >= 0, large);
        for (const track of related) tracks.push(track);
      }
      if (!tracks.length) continue;
      const times = timeline(
          tracks,
          parts.length,
          parts.some((p) => p.levels.length > 2),
        ),
        weights: number[] = [];
      for (const t of times)
        for (const part of parts) {
          let value = part.channel.number("DeformPercent");
          for (const track of take.tracks.get(part.channel) ?? [])
            value = evaluate(track, t + start, value);
          weights.push(weightAt(part, value));
        }
      write(nodes.get(model)!, "weights", times, weights);
    }
    if (channels.length) {
      glb.animations.push({ name: take.name, channels, samplers, ...(take.loop && { extras: { loop: true } }) });
      clips.push(take.name);
    }
  }
  return clips;
}
