#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import type { Point } from "./shape.ts";

const began = performance.now();
const args = process.argv.slice(2);
const values: Record<string, string> = {};
for (const flag of ["--close", "--only"]) {
  const at = args.indexOf(flag);
  if (at >= 0) values[flag] = args.splice(at, 2)[1] ?? "";
}
const file = args.find((a) => !a.startsWith("-"));
if (!file || args.includes("--help")) {
  console.log(`modeler: a script in, a model out.

  modeler chair.ts     writes chair.glb, and chair.png with the model from four sides
  modeler guide        every word a script can use

  --close door         also a close-up of one part, or of a place: --close 0.2,0.5,0,0.3 (x, y, z, metres across)
  --only door,frame    also a picture of these parts alone, to see what the others hide
`);
  process.exit(args.length && !args.includes("--help") ? 1 : 0);
}
if (file === "guide") {
  process.stdout.write(fs.readFileSync(new URL("../../docs/guide.md", import.meta.url), "utf8"));
  process.exit(0);
}
const { run, steady } = await import("./run.ts");
const { glb } = await import("./glb.ts");
const { picture } = await import("./picture.ts");
const { png } = await import("./png.ts");
const { check, flat, metres } = await import("./check.ts");
const clock = performance.now.bind(performance);
steady();
try {
  if (!fs.existsSync(file)) throw new Error("There is no such file.");
  const { name, parts } = await run(file);
  const { bytes, triangles } = glb(name, parts);
  const image = png(picture(parts));
  const to = path.join(path.dirname(file), name);
  fs.writeFileSync(`${to}.glb`, bytes);
  fs.writeFileSync(`${to}.png`, image);
  const { size, parts: list, notes, ideas } = check(parts);
  const big = Math.max(...size);
  const by = (s: readonly number[]) => s.map((x) => metres(x, big)).join(" × ");
  console.log(`${name}  ${by(size)} m  ${triangles.toLocaleString("en")} triangles  ${(bytes.length / 1024).toFixed(0)} KB  ${(clock() - began).toFixed(0)} ms`);
  {
    const wide = Math.min(28, Math.max(...list.map((p) => p.name.length)));
    for (const p of list.slice(0, 24)) {
      const facts = [`${by(p.size)}`, `from ${metres(p.low, big)} to ${metres(p.high, big)} high`, `${p.triangles.toLocaleString("en")} triangles`, `${p.closed ? "closed" : "open"}${p.pieces > 1 ? `, ${p.pieces} pieces` : ""}`];
      if (p.materials.length) facts.push(p.materials.join(", "));
      if (p.origin.some((x) => x !== 0)) facts.push(`turns at ${p.origin.map((x) => metres(x, big)).join(", ")}`);
      console.log(`  ${p.name.padEnd(wide)}  ${facts.join("  ")}`);
    }
    if (list.length > 24) console.log(`  and ${list.length - 24} more parts`);
  }
  const drawn = [`${to}.png`];
  if (Object.keys(values).length) {
    const all = flat(parts);
    const named = (text: string) =>
      text.split(",").flatMap((n) => {
        const found = all.filter((p) => p.name === n || p.name.startsWith(`${n}.`) || p.name.endsWith(`.${n}`));
        if (!found.length) throw new Error(`There is no part named ${n}. The parts are ${all.map((p) => p.name).join(", ")}.`);
        return found;
      });
    const only = values["--only"] ? named(values["--only"]).map((p) => ({ name: p.name, shape: p.shape, parts: [] })) : parts;
    const place = values["--close"]?.split(",").map(Number);
    let frame;
    if (place?.length === 4 && place.every(Number.isFinite)) {
      const [x, y, z, wide] = place as [number, number, number, number];
      frame = { low: [x - wide / 2, y - wide / 2, z - wide / 2] as Point, high: [x + wide / 2, y + wide / 2, z + wide / 2] as Point };
    } else if (values["--close"]) {
      const near = named(values["--close"]).map((p) => p.shape.bounds);
      const far = (end: "low" | "high", pick: (...x: number[]) => number): Point => [pick(...near.map((b) => b[end][0])), pick(...near.map((b) => b[end][1])), pick(...near.map((b) => b[end][2]))];
      frame = { low: far("low", Math.min), high: far("high", Math.max) };
    }
    fs.writeFileSync(`${to}-close.png`, png(picture(only, frame ? { frame } : {})));
    drawn.push(`${to}-close.png`);
  }
  for (const note of notes) console.log(`! ${note}`);
  for (const idea of ideas) console.log(`? ${idea}`);
  console.log(`${to}.glb\n${drawn.join("\n")}`);
} catch (error) {
  const { explain } = await import("./help.ts");
  const e = error as Error;
  const line = e.stack?.split("\n").find((l) => l.includes(path.basename(file)))?.match(/:(\d+)(?::\d+\)?)?$/)?.[1];
  console.error(`${path.basename(file)}${line ? `:${line}` : ""}  ${explain(e)}`);
  if (process.env["MODELER_TRACE"]) console.error(e);
  process.exit(1);
}
