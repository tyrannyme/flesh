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

test("a script runs in any project, with what it shares with others in the folder above", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flesh-"));
  try {
    fs.writeFileSync(path.join(dir, "package.json"), '{ "type": "commonjs" }');
    fs.writeFileSync(path.join(dir, "colours.ts"), 'export const red: string = "#b8433a";\n');
    fs.mkdirSync(path.join(dir, "models"));
    fs.writeFileSync(path.join(dir, "models/brick.ts"), 'import { box } from "flesh";\nimport { red } from "../colours.ts";\nexport default box(0.2, 0.1, 0.1).color(red).stand();\n');
    const { status, stdout, stderr } = spawnSync(process.execPath, [path.join(import.meta.dirname, "../src/ts/main.ts"), "models/brick.ts"], { cwd: dir, encoding: "utf8" });
    assert.equal(status, 0, stdout + stderr);
    assert.equal(stderr, "");
    assert.ok(fs.existsSync(path.join(dir, "models/brick.glb")));
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

test("the six moments of a clip can be looked at from near, from a side, and with a part alone", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flesh-"));
  try {
    fs.writeFileSync(path.join(dir, "door.ts"), `import { box, moving } from "flesh";\nconst door = box(0.4, 0.8, 0.04).stand();\nexport default moving({ door, post: box(0.05, 0.9, 0.05).stand().right(0.3) }, { clips: { open: { door: { 0: {}, 1: { turn: [0, 80, 0] } } } } });\n`);
    const look = (...more: string[]) => spawnSync(process.execPath, [path.join(import.meta.dirname, "../src/ts/main.ts"), "door.ts", "--at", "open", ...more], { cwd: dir, encoding: "utf8" });
    const size = (name: string) => { const b = fs.readFileSync(path.join(dir, name)); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
    assert.match(look().stdout, /door-at.png {2}six moments of open/);
    const plain = fs.readFileSync(path.join(dir, "door-at.png"));
    look("--from", "back");
    assert.ok(!plain.equals(fs.readFileSync(path.join(dir, "door-at.png"))));
    assert.match(look("--close", "post", "--close", "door", "--from", "front,right").stdout, /door-close.png {2}six moments of open, .* rows from the top: post from front; post from right; door from front; door from right/);
    assert.deepEqual(size("door-close.png"), [2880, 1920]);
    assert.match(look("--only", "handle").stderr, /There is no part named handle/);
    assert.match(look("--triangles").stdout, /door-triangles.png {2}six moments of open/);
    assert.match(look("--wireframe", "hard").stdout, /door-hard.png {2}six moments of open/);
    assert.match(look("--wireframe", "faces").stdout, /door-faces.png {2}six moments of open/);
    assert.match(look("--wireframe", "all").stderr, /Choose --wireframe/);
    const alone = spawnSync(process.execPath, [path.join(import.meta.dirname, "../src/ts/main.ts"), "door.glb", "--triangles", "--dark", "--close", "post"], { cwd: dir, encoding: "utf8" });
    assert.match(alone.stdout, /door-triangles.png$/m, alone.stderr);
    assert.deepEqual(size("door-triangles.png"), [1440, 720]);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

test("an error names the file and the line where it is, also in a file that the script imports", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flesh-"));
  try {
    const said = (script: string, shared: string) => {
      fs.mkdirSync(path.join(dir, "lib"), { recursive: true });
      fs.writeFileSync(path.join(dir, "table.ts"), script);
      fs.writeFileSync(path.join(dir, "lib/leg.ts"), shared);
      const { status, stderr } = spawnSync(process.execPath, [path.join(import.meta.dirname, "../src/ts/main.ts"), "table.ts"], { cwd: dir, encoding: "utf8" });
      assert.equal(status, 1);
      return stderr;
    };
    const table = 'import { leg } from "./lib/leg.ts";\n\nexport default leg();\n';
    assert.match(said(table, 'import { tube } from "flesh";\nexport const leg = () =>\n  tube([[0, 0, 0]], 1);\n'), /^lib\/leg\.ts:3, from table\.ts:3 {2}tube: the path needs/);
    assert.match(said(table, "\nexport const leg: = 3;\n"), /^lib\/leg\.ts:2 {2}Unexpected token/);
    assert.match(said('import { box } from "flesh";\nexport default box(1, 1, 1).nope();\n', ""), /^table\.ts:2 {2}There is no nope/);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

test("a script with brackets in its name gets the line of the error", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flesh-"));
  try {
    const name = "lamp (copy).ts";
    fs.writeFileSync(path.join(dir, name), 'import { ball } from "flesh";\nexport default ball(-1);\n');
    const { stderr } = spawnSync(process.execPath, [path.join(import.meta.dirname, "../src/ts/main.ts"), name], { cwd: dir, encoding: "utf8" });
    assert.match(stderr, /^lamp \(copy\)\.ts:2 {2}ball:/);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

test("a model cannot depend on the time at which the script runs", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flesh-"));
  try {
    fs.writeFileSync(path.join(dir, "clock.ts"), 'import { ball } from "flesh";\nexport default ball(performance.now());\n');
    const { stderr } = spawnSync(process.execPath, [path.join(import.meta.dirname, "../src/ts/main.ts"), "clock.ts"], { cwd: dir, encoding: "utf8" });
    assert.match(stderr, /^clock\.ts:2 {2}performance.now.*same script/);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

test("a packed pose stands on the same ground when its file is read back", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flesh-"));
  try {
    fs.writeFileSync(path.join(dir, "lift.ts"), 'import { box, moving } from "flesh";\nexport default moving({ board: box(1.1, 0.73, 0.15).stand() }, { clips: { lift: { board: { 0: {}, 1: { move: [0, 0.2, 0] } } } } });\n');
    const draw = (...args: string[]) => {
      const { status, stderr } = spawnSync(process.execPath, [path.join(import.meta.dirname, "../src/ts/main.ts"), ...args, "--at", "lift,0.5"], { cwd: dir, encoding: "utf8" });
      assert.equal(status, 0, stderr);
      return fs.readFileSync(path.join(dir, "lift-at.png"));
    };
    assert.ok(draw("lift.ts", "--packed").equals(draw("lift.glb")));
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

test("convert writes either format only to a new file, and scripts can use the FBX reader outside the installation", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flesh-"));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const run = (...args: string[]) => spawnSync(process.execPath, [path.join(import.meta.dirname, "../src/ts/main.ts"), ...args], { cwd: dir, encoding: "utf8" });
  fs.writeFileSync(path.join(dir, "box.ts"), 'import { box } from "flesh"; export default { body: box(1, 2, 3).stand() };');
  assert.equal(run("box.ts").status, 0);
  assert.equal(run("convert", "box.glb", "box.fbx").status, 0);
  assert.equal(run("convert", "box.glb", "linear.fbx", "--linear-colors").status, 0);
  assert.match(run("convert", "box.glb", "fly.fbx", "--clip", "fly").stderr, /No FBX clip/);
  assert.match(run("convert", "box.fbx", "fly.glb", "--clip", "fly").stderr, /writing FBX/);
  assert.match(run("convert", "box.fbx", "box.glb").stderr, /already exists/);
  assert.equal(run("convert", "box.fbx", "back.glb").status, 0);
  assert.equal(fs.readFileSync(path.join(dir, "back.glb")).toString("ascii", 0, 4), "glTF");
  fs.writeFileSync(path.join(dir, "edit.ts"), `import { readFileSync } from "node:fs";
import { model } from "flesh";
import { readFbx } from "flesh/fbx";
export default model(readFbx(readFileSync("box.fbx")).bytes);`);
  const edit = run("edit.ts");
  assert.equal(edit.status, 0, edit.stderr);
});

test("--vox saves the grid of a script alongside its model", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flesh-"));
  try {
    fs.writeFileSync(path.join(dir, "brick.ts"), 'import { voxels } from "flesh"; export default voxels([2, 1, 1], g => g.layer(0, ["aa"], {a: "#abc"})).stand();');
    const { status, stdout, stderr } = spawnSync(process.execPath, [path.join(import.meta.dirname, "../src/ts/main.ts"), "brick.ts", "--vox"], { cwd: dir, encoding: "utf8" });
    assert.equal(status, 0, stdout + stderr);
    assert.deepEqual(fs.readdirSync(dir).sort(), ["brick.glb", "brick.png", "brick.ts", "brick.vox"]);
    assert.match(stdout, /brick\.vox/);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});
