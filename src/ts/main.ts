#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const began = performance.now();
const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("-"));
if (!file || args.includes("--help")) {
  console.log(`modeler: a script in, a model out.

  modeler chair.ts     writes chair.glb, and chair.png with the model from four sides
  modeler guide        every word a script can use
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
const { check, metres } = await import("./check.ts");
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
  const { size, parts: list, notes } = check(parts);
  const big = Math.max(...size);
  const by = (s: readonly number[]) => s.map((x) => metres(x, big)).join(" × ");
  console.log(`${name}  ${by(size)} m  ${triangles.toLocaleString("en")} triangles  ${(bytes.length / 1024).toFixed(0)} KB  ${(clock() - began).toFixed(0)} ms`);
  if (list.length > 1) {
    const wide = Math.min(28, Math.max(...list.map((p) => p.name.length)));
    for (const p of list.slice(0, 24)) console.log(`  ${p.name.padEnd(wide)}  ${by(p.size)}  from ${metres(p.low, big)} to ${metres(p.high, big)} high`);
    if (list.length > 24) console.log(`  and ${list.length - 24} more parts`);
  }
  for (const note of notes) console.log(`! ${note}`);
  console.log(`${to}.glb\n${to}.png`);
} catch (error) {
  const { explain } = await import("./help.ts");
  const e = error as Error;
  const line = e.stack?.split("\n").find((l) => l.includes(path.basename(file)))?.match(/:(\d+)(?::\d+\)?)?$/)?.[1];
  console.error(`${path.basename(file)}${line ? `:${line}` : ""}  ${explain(e)}`);
  if (process.env["MODELER_TRACE"]) console.error(e);
  process.exit(1);
}
