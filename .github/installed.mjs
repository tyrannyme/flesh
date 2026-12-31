// A host that installs the download as a dependency must strip the types itself under node_modules.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";

const root = new URL("./node_modules/flesh/src/ts/", import.meta.url);
assert.equal(import.meta.resolve("flesh"), new URL("index.ts", root).href);
assert.equal(import.meta.resolve("flesh/fbx"), new URL("fbx.ts", root).href);
registerHooks({
  load(url, context, next) {
    if (!url.startsWith(root.href) || !url.endsWith(".ts")) return next(url, context);
    const source = stripTypeScriptTypes(readFileSync(new URL(url), "utf8"));
    return { format: "module", source, shortCircuit: true };
  },
});

const { human } = await import("flesh");
const { readFbx, writeFbx } = await import("flesh/fbx");
// These calls exercise both human.bin and flesh.wasm from the installed location.
assert.ok(Math.abs(human({ tall: 1.8 }).skin.bounds.high[1] - 1.8) < 0.0001);
const fbx = writeFbx(readFileSync("cannon.glb"));
const back = readFbx(fbx.bytes);
assert.deepEqual(back.clips.slice().sort(), ["fire", "idle"]);
assert.deepEqual(back.missingTextures, []);
writeFileSync("cannon.fbx", fbx.bytes);
writeFileSync("cannon-back.glb", back.bytes);
