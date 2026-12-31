// A script that is in no file, as a program that keeps its models elsewhere runs one: each in a process of its own.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { png } from "../src/ts/png.ts";
import { radio } from "./radio.ts";

type Answer = { glb?: string; vox?: string; report?: { notes: string[] }; printed: string; modules: string[]; wrong?: string };

/** What a job gives, or what it says is wrong. Bytes go in and out as base64. */
function run(job: { script: string; modules?: Record<string, string>; palette?: Record<string, string>; picture?: Uint8Array; model?: string; change?: string }): Answer {
  const program = `
    const { job } = await import(${JSON.stringify(new URL("../src/ts/job.ts", import.meta.url).href)});
    const { picture, model, change, ...rest } = ${JSON.stringify({ ...job, picture: job.picture && Buffer.from(job.picture).toString("base64") })};
    const bytes = (text) => new Uint8Array(Buffer.from(text, "base64"));
    const out = process.stdout, end = process.exit.bind(process);
    const answer = await job({ name: "crate", ...rest, ...(picture && { references: { sheet: bytes(picture) } }), ...(model && { model: bytes(model) }), ...(change && { change: bytes(change) }) })
      .then((done) => ({ ...done, vox: done.vox && Buffer.from(done.vox).toString("base64"), glb: done.glb && Buffer.from(done.glb).toString("base64") }), (error) => ({ wrong: error.message, printed: error.printed, modules: [] }));
    out.write(JSON.stringify(answer), () => end(0));`;
  const { stdout, stderr } = spawnSync(process.execPath, ["--input-type=module", "-e", program], { encoding: "utf8", maxBuffer: 1 << 26 });
  assert.ok(stdout, stderr);
  return JSON.parse(stdout) as Answer;
}

const kit = `import { box, type Shape } from "flesh";
/** A crate of any size. */
export const crate = (size: number): Shape => {
  if (size > 2) throw new Error("A crate is 2 m at most.");
  return box(size, size, size).round(0.02);
};`;

test("a script builds from the modules, the colours and the pictures it is given, and the model can be asked about", () => {
  const picture = png({ width: 2, height: 1, rgb: Uint8Array.of(255, 0, 0, 0, 0, 255) });
  const made = run({
    modules: { crates: kit, unused: "export const no = 1;" },
    palette: { Reed: "#7fa650" },
    picture,
    script: `import { crate } from "./crates.ts";
import { palette, references } from "pack";
console.log("reed", palette.Reed, references.sheet.at(0.9, 0.5));
export default { body: crate(1).up(0.5).color(palette.Reed), lid: crate(0.4).up(1.19).color(references.sheet.at(0, 0)!) };`,
  });
  assert.equal(made.wrong, undefined);
  assert.equal(made.printed, "reed #7fa650 #0000ff");
  assert.deepEqual(made.modules, ["crates"]);
  assert.deepEqual(made.report!.notes, []);
  const asked = run({ model: made.glb!, script: `import model, { parts } from "model";\nconsole.log(Object.keys(model), model.lid);\nconsole.log(parts[0].closed);` });
  assert.equal(asked.printed, "[ 'body', 'lid' ] Shape { size: [0.4, 0.4, 0.4], low: [-0.2, 0.99, -0.2], high: [0.2, 1.39, 0.2] }\ntrue");
  assert.equal(asked.glb, undefined);
});

test("a job can measure a model sheet from the pack", () => {
  const made = run({
    picture: radio(),
    script: `import { sheet, box } from "flesh";
import { references } from "pack";
const plan = sheet(references.sheet.png, 1.5);
console.log(plan.front.color(0.75, 0));
export default box(1, 1, 1).up(0.5);`,
  });
  assert.equal(made.wrong, undefined);
  assert.equal(made.printed, "#27202d");
});

test("a mistake names its line, in the script and in the module, and says what to write", () => {
  const wrong = (script: string, more = {}) => run({ script, ...more }).wrong!;
  assert.match(wrong(`import { cylinder } from "flesh";\n\nexport default cylinder(1, 2);`), /^Line 1: There is no cylinder\. Write drum\(/);
  assert.match(wrong(`import { box } from "flesh";\nconst a: number = 1;\nexport default box(a, 1, 1).bevel(0.1);`), /^Line 3: There is no bevel\. Write \.round/);
  assert.match(wrong(`import { box } from "flesh";\nexport default { a: box(1, 1, 1) `), /^Line 2: .*\n  2 \| export default/);
  assert.match(wrong(`import { box } from "flesh";\nconst a = 1;\nconst a = 2;\nexport default box(a, 1, 1);`), /^Line 3: Identifier 'a' has already been declared/);
  assert.match(wrong(`import { crate } from "crates";\n\nexport default crate(3);`, { modules: { crates: kit } }), /^Module crates, line 4: A crate is 2 m at most\.[^]*called from line 3 of the script/);
  assert.match(wrong(`import { palette } from "pack";\nconsole.log(palette.Red);`, { palette: { Reed: "#7fa650" } }), /^Line 2: There is no colour "Red" in palette\. There is Reed\./);
  assert.match(wrong(`import { box } from "flesh";\nbox(1, 1, 1);`), /exports nothing/);
});

test("a script reaches no file, no network, no clock and no other program", () => {
  for (const [script, says] of [
    [`import fs from "node:fs";\nexport default 1;`, /^Line 1: A script can't import "node:fs"\. It can import "flesh" and "pack"/],
    [`export default await import("/etc/hostname");`, /can't import "\/etc\/hostname"/],
    [`export default await new Function("return import('node:fs')")();`, /can't import "node:fs"|dynamic import/],
    [`import { text } from "flesh";\nexport default text("A", 1, 1, { font: "/etc/hostname" });`, /^Line 2: text: this script is not in a folder/],
    [`export default new Date().getTime();`, /^Line 1: The date of today gives something else on every run/],
  ] as const)
    assert.match(run({ script }).wrong ?? "nothing is wrong", says);
  const { printed } = run({ script: `import { box } from "flesh";\nconst all = globalThis as any;\nconsole.log(["process", "fetch", "WebSocket", "performance", "crypto", "require"].filter((name) => all[name] !== undefined), new Function("return typeof process")());\nexport default box(1, 1, 1).up(0.5);` });
  assert.equal(printed, "[] undefined");
});

test("a script changes a finished model, keeps the rest of it, and is told what it left behind", () => {
  const old = run({ script: `import { box, moving, socket } from "flesh";
export default moving({ body: box(1, 0.5, 1).up(0.25).color("#884422").wood(), lid: box(1, 0.1, 1).up(0.55).color("#224488").pivot(0, 0.5, -0.5), socket_top: socket([0, 0.6, 0]) }, { clips: { open: { lid: { 0: {}, 1: { turn: [-60, 0, 0] } } } } });` });
  assert.equal(old.wrong, undefined);
  const made = run({ change: old.glb!, script: `import model, { clips, sockets } from "model";
import { box, socket } from "flesh";
console.log(Object.keys(model), clips[0].name, sockets[0].at.map((x) => +x.toFixed(3)));
export default { ...model, body: model.body.cut(box(0.4, 0.2, 0.4).up(0.05)) };` });
  assert.equal(made.wrong, undefined);
  assert.equal(made.printed, "[ 'body', 'lid' ] open [ 0, 0.6, 0 ]");
  assert.deepEqual(made.report!.notes.map((n) => n.split(",")[0]), ["The saved model moves in the clip open", "The saved model has the socket socket_top"]);
  const kept = run({ model: made.glb!, script: `import model, { parts } from "model";\nconsole.log(model.body.materials[0].name, model.lid.origin.map((x) => +x.toFixed(3)), parts.map((p) => p.closed));` });
  const before = run({ model: old.glb!, script: `import model from "model";\nconsole.log(model.body.materials[0].name);` });
  assert.equal(kept.printed, `${before.printed} [ 0, 0.5, -0.5 ] [ true, true ]`);
  const again = run({ change: old.glb!, script: `import model, { sockets } from "model";
import { moving, socket } from "flesh";
export default moving({ ...model, socket_top: socket(sockets[0].at) }, { clips: { open: { lid: { 0: {}, 1: { turn: [-60, 0, 0] } } } } });` });
  assert.equal(again.wrong, undefined);
  assert.deepEqual(again.report!.notes, []);
  assert.match(run({ script: 'import model from "model";\nexport default model.body;' }).wrong!, /Only a script about a saved model can import "model"/);
});

test("a change can keep the saved skeleton, socket and clips while changing a part and adding a clip", () => {
  const old = run({ script: `import { box, moving, socket } from "flesh";
export default moving({ coat: box(1, 2, 1).stand().follow(([, y]) => ({ A: 1-y/2, B: y/2 })), socket_pin: socket([0, 1, 0]).follow("B") }, {
  bones: { A: { from: [0,0,0], to: [0,1,0] }, B: { on: "A", to: [0,2,0] } },
  clips: { turn: { B: { 0: {}, 1: { turn: [0,15,0] } } } }
});` });
  assert.equal(old.wrong, undefined);
  const made = run({ change: old.glb!, script: `import model from "model";
import { moving, box } from "flesh";
export default moving(model, { parts: { coat: model.coat.color("#258"), button: box(.1,.1,.1).up(1).front(.5).follow(model.coat) },
  clips: { lean: { B: { 0: {}, 1: { turn: [0,0,5] } } } } });` });
  assert.equal(made.wrong, undefined);
  assert.ok(!made.report!.notes.some((n) => n.startsWith("The saved model")));
  const info = run({ model: made.glb!, script: `import model, { bones, sockets, clips } from "model";
console.log(Object.keys(model), bones, sockets.map(s=>s.name), clips.map(c=>c.name));` });
  assert.equal(info.printed, "[ 'coat', 'button' ] [ 'A', 'B' ] [ 'socket_pin' ] [ 'turn', 'lean' ]");
  const omitted = run({ change: made.glb!, script: `import model from "model"; import { moving } from "flesh";
export default moving(model, { clips: { turn: null } });` });
  assert.equal(omitted.wrong, undefined);
  assert.equal(omitted.report!.notes.filter((n) => n.startsWith("The saved model moves in the clip turn,")).length, 1);
});

test("a job saves its exported grids with the GLB and leaves a note if they cannot share a VOX file", () => {
  const script = `import { voxels } from "flesh";
    const a = voxels([3, 3, 3], g => g.box([0, 0, 0], [3, 3, 3], "#123"));
    export default { body: a, lid: a.up(3 / 16) };`;
  const made = run({ script });
  assert.ok(made.glb && made.vox, made.wrong);
  assert.equal(Buffer.from(made.vox, "base64").toString("ascii", 0, 4), "VOX ");
  assert.equal(run({ script }).vox, made.vox);
  for (const [paint, why] of [
    ['voxels([257, 1, 1], g => g.box([0, 0, 0], [257, 1, 1], "#fff"))', /256 cells/],
    ['voxels([256, 1, 1], g => { for (let i = 0; i < 256; i++) g.box([i, 0, 0], [1, 1, 1], "#" + i.toString(16).padStart(6, "0")); })', /255 colours/],
  ] as const) {
    const big = run({ script: `import { voxels } from "flesh"; export default ${paint};` });
    assert.ok(big.glb, big.wrong);
    assert.equal(big.vox, undefined);
    assert.match(big.report!.notes.join(" "), why);
  }
});

test("questions and edits find a jointed part by path or node name and only list it once", () => {
  const old = run({ script: `import { box, moving } from "flesh";
export default moving({ cart: { wheel: box(1, 1, 1) } }, { clips: { roll: { "cart.wheel": { 0: {}, 1: { turn: [0, 0, 45] } } } } });` });
  assert.ok(old.glb, old.wrong);
  const ask = `import model, { clips } from "model";
console.log(Object.keys({ ...model }), model.wheel === model["cart.wheel"], model.wheel.size[0], clips[0].name);`;
  const trial = run({ model: old.glb, script: `${ask}
import { moving } from "flesh";
const made = moving(model, { parts: { "cart.wheel": model.wheel.scale(2) } });
console.log(made.parts.length);` });
  assert.equal(trial.wrong, undefined);
  assert.equal(trial.glb, undefined);
  for (const code of ["export default undefined", "export const item = 1"])
    assert.match(run({ model: old.glb, script: code }).wrong!, /cannot export/);
  const before = run({ model: old.glb, script: ask });
  assert.equal(before.printed, "[ 'cart.wheel' ] true 1 roll", before.wrong);
  const made = run({ change: old.glb, script: `${ask}
import { moving } from "flesh";
export default moving(model, { parts: { "cart.wheel": model["cart.wheel"].scale(2) } });` });
  assert.ok(made.glb, made.wrong);
  assert.equal(made.printed, "[ 'wheel' ] true 1 roll");
  const after = run({ model: made.glb, script: ask });
  assert.equal(after.printed, "[ 'cart.wheel' ] true 2 roll", after.wrong);
});
