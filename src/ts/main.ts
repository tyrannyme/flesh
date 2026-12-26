#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const began = performance.now();
const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("-"));
if (!file) {
  console.log(`modeler: a script in, a model out.

  modeler chair.ts     writes chair.glb and chair.png
`);
  process.exit(args.length ? 1 : 0);
}
const { run, steady } = await import("./run.ts");
const { glb } = await import("./glb.ts");
const { picture } = await import("./picture.ts");
const { png } = await import("./png.ts");
const clock = performance.now.bind(performance);
steady();
try {
  const t0 = clock();
  const { name, parts } = await run(file);
  const t1 = clock();
  const { bytes, triangles } = glb(name, parts);
  const t2 = clock();
  const drawn = picture(parts);
  const t3 = clock();
  const image = png(drawn);
  const t4 = clock();
  const to = path.join(path.dirname(file), name);
  fs.writeFileSync(`${to}.glb`, bytes);
  fs.writeFileSync(`${to}.png`, image);
  const ms = (x: number) => `${x.toFixed(1)} ms`;
  console.log(`${name}  ${triangles.toLocaleString("en")} triangles  ${(bytes.length / 1024).toFixed(1)} KB`);
  console.log(`model ${ms(t1 - t0)}  glb ${ms(t2 - t1)}  pictures ${ms(t3 - t2)}  png ${ms(t4 - t3)}  all ${ms(clock() - began)}`);
} catch (error) {
  const e = error as Error;
  const line = e.stack?.split("\n").find((l) => l.includes(path.basename(file)))?.match(/:(\d+):\d+\)?$/)?.[1];
  console.error(`${path.basename(file)}${line ? `:${line}` : ""}  ${e.message}`);
  if (process.env["MODELER_TRACE"]) console.error(e);
  process.exit(1);
}
