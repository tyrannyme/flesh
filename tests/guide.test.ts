import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { glb } from "../src/ts/glb.ts";
import { png } from "../src/ts/png.ts";
import { read } from "../src/ts/read.ts";
import { run, steady } from "../src/ts/run.ts";
import { partsOf } from "../src/ts/script.ts";
import { box, material, rod } from "../src/ts/shape.ts";
import { radio } from "./radio.ts";

const guide = fs.readFileSync(new URL("../docs/guide.md", import.meta.url), "utf8");
const blocks = [...guide.matchAll(/^ *```ts\n([\s\S]*?)^ *```/gm)];
assert.ok(blocks.length);
// The files that examples read from beside the script.
const beside = {
  "radio.png": radio(),
  "belt.glb": glb("belt", partsOf({ belt: box(1, 0.2, 0.3)
    .of(material("leather", "#fff", { image: { name: "belt", png: radio() } }))
    .uv(([x, y]) => [x + 0.5, y * 5 + 0.5]) }, "belt")).bytes,
  "cart.glb": glb("cart", partsOf({ bed: box(1, 0.1, 0.5).up(0.4), wheel: rod(0.6, 0.2).turn("x", 90).up(0.2) }, "cart")).bytes,
  "brick.png": png({ width: 2, height: 2, rgb: Uint8Array.of(180, 80, 60, 160, 70, 50, 160, 70, 50, 180, 80, 60) }),
};
steady();
for (const block of blocks) {
  const line = guide.slice(0, block.index).split("\n").length;
  test(`guide.md line ${line} builds a model`, async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flesh-"));
    t.after(() => fs.rmSync(dir, { recursive: true }));
    const file = path.join(dir, "model.ts");
    fs.writeFileSync(file, block[1]!);
    for (const [name, bytes] of Object.entries(beside)) if (block[1]!.includes(name)) fs.writeFileSync(path.join(dir, name), bytes);
    const { parts, motion, name, web } = await run(file);
    const { bytes, triangles } = glb(name, motion?.parts ?? parts, motion, block[1]!.includes("export const web") ? { web } : {});
    assert.ok(triangles > 0);
    assert.ok(read(bytes).length);
  });
}
