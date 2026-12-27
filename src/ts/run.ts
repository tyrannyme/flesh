import { registerHooks } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Part } from "./glb.ts";
import { Moving } from "./motion.ts";
import { beside } from "./text.ts";
import { partsOf, refuse, same } from "./script.ts";

const words = new URL("./index.ts", import.meta.url).href;
const engine = new URL("./", import.meta.url).href;
let turn = 0;
let within = "";

registerHooks({
  resolve(name, context, next) {
    if (name === "flesh") return { url: words, shortCircuit: true };
    const found = next(name, context);
    // A script's own files are read again on every run; the engine's are not.
    return within && found.url.startsWith(within) && !found.url.startsWith(engine) ? { ...found, url: `${found.url.split("?")[0]}?run=${turn}` } : found;
  },
});

/** Takes chance and time away from scripts, and gives them the engine's maths, which is the same everywhere. */
export function steady(): void {
  Object.assign(Math, same());
  const today = refuse("The date of today", "Write the date you mean.") as never;
  globalThis.Date = new Proxy(Date, { construct: (date, given) => (given.length ? Reflect.construct(date, given) : (today as () => never)()), apply: today }) as DateConstructor;
  Date.now = today;
}

/** Runs a script and gives the parts it exports. */
export async function run(file: string): Promise<{ name: string; parts: Part[]; motion?: Moving }> {
  turn++;
  beside(path.dirname(path.resolve(file)));
  const url = pathToFileURL(path.resolve(file)).href;
  within = url.slice(0, url.lastIndexOf("/") + 1);
  const made = ((await import(url)) as { default?: unknown }).default;
  const name = path.basename(file).replace(/\.[^.]+$/, "");
  return { name, parts: partsOf(made, name), ...(made instanceof Moving ? { motion: made } : {}) };
}
