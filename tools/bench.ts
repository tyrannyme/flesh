// Processor time for one script, after a few runs to warm up: `node tools/bench.ts FILE [RUNS]`.
import { run } from "../src/ts/run.ts";
import { glb } from "../src/ts/glb.ts";
import { picture } from "../src/ts/picture.ts";
import { png } from "../src/ts/png.ts";

const [file, runs = "12"] = process.argv.slice(2);
const spent: Record<string, number[]> = {};
async function time<T>(what: string, f: () => T | Promise<T>): Promise<T> {
  const from = process.threadCpuUsage();
  const got = await f();
  const { user, system } = process.threadCpuUsage(from);
  (spent[what] ??= []).push((user + system) / 1000);
  return got;
}
for (let i = 0; i < +runs; i++) {
  const { name, parts } = await time("script", () => run(file!));
  await time("glb", () => glb(name, parts));
  const drawn = await time("pictures", () => picture(parts));
  await time("png", () => png(drawn));
}
for (const [what, all] of Object.entries(spent)) console.log(what.padEnd(9), `first ${all[0]!.toFixed(1)} ms   best ${Math.min(...all).toFixed(1)} ms`);
