import { registerHooks } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Part } from "./glb.ts";
import { Moving } from "./motion.ts";
import { beside } from "./text.ts";
import { partsOf, refuse, same } from "./script.ts";
import { webOf, type Web } from "./web.ts";

const words = new URL("./index.ts", import.meta.url).href;
const engine = new URL("./", import.meta.url).href;
let turn = 0;
let within = "";

registerHooks({
  resolve(name, context, next) {
    if (name === "flesh") return { url: words, shortCircuit: true };
    const found = next(name, context);
    if (!within || !found.url.startsWith("file:") || found.url.startsWith(engine)) return found;
    // A script's own files are read again on every run; the engine's are not. And a script imports, whatever the project around it says its files are.
    const plain = found.url.split("?")[0]!;
    return { ...found, ...(found.url.startsWith(within) ? { url: `${plain}?run=${turn}` } : {}), ...(plain.endsWith(".ts") ? { format: "module-typescript" } : {}) };
  },
});

/** Takes chance and time away from scripts, and gives them the engine's maths, which is the same everywhere. */
export function steady(): void {
  Object.assign(Math, same());
  const today = refuse("The date of today", "Write the date you mean.") as never;
  globalThis.Date = new Proxy(Date, { construct: (date, given) => (given.length ? Reflect.construct(date, given) : (today as () => never)()), apply: today }) as DateConstructor;
  Date.now = today;
}

/** Runs a script and gives the parts it exports, and what it says about `--web`. */
export async function run(file: string): Promise<{ name: string; parts: Part[]; motion?: Moving; web: Web }> {
  turn++;
  beside(path.dirname(path.resolve(file)));
  const url = pathToFileURL(path.resolve(file)).href;
  within = url.slice(0, url.lastIndexOf("/") + 1);
  const { default: made, web } = (await import(url)) as { default?: unknown; web?: unknown };
  const name = path.basename(file).replace(/\.[^.]+$/, "");
  return { name, parts: partsOf(made, name), web: webOf(web), ...(made instanceof Moving ? { motion: made } : {}) };
}
