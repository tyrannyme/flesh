import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

test("a person who has no hands and no head yet is built and drawn all the same", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flesh-"));
  try {
    fs.writeFileSync(path.join(dir, "half.ts"), `import { box, moving, person } from "flesh";\nconst bones = person(1.7);\nexport default moving({ hips: box(0.3, 0.9, 0.2).up(0.45).follow("Hips") }, { bones, clips: {} });\n`);
    const { status, stdout, stderr } = spawnSync(process.execPath, [path.join(import.meta.dirname, "../src/ts/main.ts"), "half.ts"], { cwd: dir, encoding: "utf8" });
    assert.equal(status, 0, stdout + stderr);
    assert.deepEqual(fs.readdirSync(dir).sort(), ["half.glb", "half.png", "half.ts"]);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});
