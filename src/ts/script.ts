import type { Part } from "./glb.ts";
import { maths } from "./kernel.ts";
import { Moving } from "./motion.ts";
import { Shape } from "./shape.ts";

export const refuse = (what: string, instead: string) => () => {
  throw new Error(`${what} gives something else on every run, so the same script would make another model. ${instead}`);
};

/** The parts of Math that differ between computers or runs, from the engine instead. */
export function same(): Partial<Math> {
  const atan2 = maths("atan2");
  return {
    ...Object.fromEntries(["sin", "cos", "tan", "asin", "acos", "exp", "pow"].map((name) => [name, maths(name)])),
    atan2,
    atan: (x) => atan2(x, 1),
    log: maths("ln"),
    random: refuse("Math.random", "Use random(seed) from flesh."),
  };
}

/** What a script exports, as named parts. */
export function partsOf(made: unknown, name: string): Part[] {
  if (made === undefined) throw new Error("The script exports nothing. End it with: export default { seat, legs }");
  if (made instanceof Moving) return made.still;
  if (made instanceof Shape) return [{ name, shape: made, parts: [] }];
  const parts = within(made, "");
  if (!parts.length) throw new Error("The script exports an empty model.");
  return parts;
}

function within(from: unknown, place: string): Part[] {
  if (from instanceof Moving) throw new Error(`${place} is a moving model inside another one. Put all parts in one: export default moving({ … }, { bones, clips }).`);
  if (!from || typeof from !== "object") throw new Error(`${place || "The export"} is ${JSON.stringify(from)}, not a shape.`);
  return Object.entries(from).map(([name, value]) =>
    value instanceof Shape ? { name, shape: value, parts: [] } : { name, parts: within(value, place ? `${place}.${name}` : name) },
  );
}
