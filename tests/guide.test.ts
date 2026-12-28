import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { glb } from "../src/ts/glb.ts";
import { read } from "../src/ts/read.ts";
import { run, steady } from "../src/ts/run.ts";

const guide = fs.readFileSync(new URL("../docs/guide.md", import.meta.url), "utf8");
const blocks = [...guide.matchAll(/^ *```ts\n([\s\S]*?)^ *```/gm)];
assert.ok(blocks.length);
steady();
for (const block of blocks) {
  const line = guide.slice(0, block.index).split("\n").length;
  test(`guide.md line ${line} builds a model`, async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flesh-"));
    t.after(() => fs.rmSync(dir, { recursive: true }));
    const file = path.join(dir, "model.ts");
    fs.writeFileSync(file, block[1]!);
    const { parts, motion, name, web } = await run(file);
    const { bytes, triangles } = glb(name, motion?.parts ?? parts, motion, block[1]!.includes("export const web") ? { web } : {});
    assert.ok(triangles > 0);
    assert.ok(read(bytes).length);
  });
}
