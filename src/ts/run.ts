import { registerHooks } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { maths } from "./kernel.ts";
import { Shape } from "./shape.ts";
import type { Part } from "./glb.ts";

const words = new URL("./index.ts", import.meta.url).href;
let turn = 0;
let within = "";

registerHooks({
  resolve(name, context, next) {
    if (name === "modeler") return { url: words, shortCircuit: true };
    const found = next(name, context);
    // A script's own files are read again on every run; the engine's are not.
    return within && found.url.startsWith(within) && found.url !== words ? { ...found, url: `${found.url.split("?")[0]}?run=${turn}` } : found;
  },
});

const refuse = (what: string, instead: string) => () => {
  throw new Error(`${what} gives something else on every run, so the same script would make another model. ${instead}`);
};

/** Takes chance and time away from scripts, and gives them the engine's maths, which is the same everywhere. */
export function steady(): void {
  for (const name of ["sin", "cos", "tan", "asin", "acos", "atan2", "exp", "pow"] as const) Math[name] = maths(name) as never;
  Math.atan = (x) => Math.atan2(x, 1);
  Math.log = maths("ln");
  Math.random = refuse("Math.random", "Use random(seed) from modeler.");
  Date.now = refuse("Date.now", "Write the date you mean.") as never;
}

/** Runs a script and gives the parts it exports. */
export async function run(file: string): Promise<{ name: string; parts: Part[] }> {
  turn++;
  const url = pathToFileURL(path.resolve(file)).href;
  within = url.slice(0, url.lastIndexOf("/") + 1);
  const made = ((await import(url)) as { default?: unknown }).default;
  const name = path.basename(file).replace(/\.[^.]+$/, "");
  if (made === undefined) throw new Error("The script exports nothing. End it with: export default { seat, legs }");
  const parts = made instanceof Shape ? [{ name, shape: made, parts: [] }] : partsOf(made, "");
  if (!parts.length) throw new Error("The script exports an empty model.");
  return { name, parts };
}

function partsOf(from: unknown, place: string): Part[] {
  if (!from || typeof from !== "object") throw new Error(`${place || "The export"} is ${JSON.stringify(from)}, not a shape.`);
  return Object.entries(from).map(([name, value]) =>
    value instanceof Shape ? { name, shape: value, parts: [] } : { name, parts: partsOf(value, place ? `${place}.${name}` : name) },
  );
}
