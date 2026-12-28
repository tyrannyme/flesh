// Installs the engine for every folder on this computer: node tools/install.ts [FOLDER [BIN]]
// It takes the last commit, builds it, tries it and only then puts it in place. Nothing is read from this checkout afterwards.
//
//   FOLDER/<commit>/   the engine, its guide and its examples   (~/.local/share/flesh)
//   FOLDER/current     the one in use. Earlier ones stay, each with its own command: FOLDER/<commit>/src/ts/main.ts
//   BIN/flesh          starts it                                (~/.local/bin)
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const [folder = path.join(os.homedir(), ".local/share/flesh"), bin = path.join(os.homedir(), ".local/bin")] = process.argv.slice(2).map((p) => path.resolve(p));
const repo = path.resolve(import.meta.dirname, "..");

function run(command: string, args: string[], cwd: string): string {
  const { status, stdout, stderr, error } = spawnSync(command, args, { cwd, encoding: "utf8", maxBuffer: 2 ** 28 });
  if (error || status) throw new Error(`${command} ${args.join(" ")}\n${error?.message ?? `${stdout}${stderr}`}`);
  return stdout.trim();
}
/** Points a link somewhere else in one step, so that it is never missing for whoever runs it meanwhile. */
function point(link: string, to: string): void {
  const there = fs.lstatSync(link, { throwIfNoEntry: false });
  if (there && !there.isSymbolicLink()) throw new Error(`${link} is a file of somebody else. Move it away, or name another folder.`);
  const fresh = `${link}.${process.pid}`;
  fs.symlinkSync(to, fresh);
  fs.renameSync(fresh, link);
}

const [commit = "", date = ""] = run("git", ["log", "-1", "--format=%h %cs"], repo).split(" ");
const place = path.join(folder, commit);
if (!fs.existsSync(place)) {
  fs.mkdirSync(folder, { recursive: true });
  const work = fs.mkdtempSync(path.join(folder, ".new-"));
  try {
    const tar = path.join(work, "all.tar");
    run("git", ["archive", "-o", tar, commit], repo);
    const all = path.join(work, "all");
    fs.mkdirSync(all);
    run("tar", ["xf", tar, "-C", all], repo);
    run("blood", ["build", "door", "--target", "wasm32-unknown-unknown", "--emit", "cdylib", "-o", "flesh.wasm"], all);
    const made = path.join(work, "made");
    for (const part of ["src/ts", "examples", "docs/guide.md", "docs/moving.md", "flesh.wasm", "package.json", "LICENSE"]) fs.cpSync(path.join(all, part), path.join(made, part), { recursive: true });
    fs.writeFileSync(path.join(made, "installed.json"), `${JSON.stringify({ commit, date })}\n`);
    fs.chmodSync(path.join(made, "src/ts/main.ts"), 0o755);
    const script = path.join(work, "chair.ts");
    fs.copyFileSync(path.join(made, "examples/chair.ts"), script);
    run(path.join(made, "src/ts/main.ts"), [script], work);
    fs.renameSync(made, place);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}
point(path.join(folder, "current"), commit);
fs.mkdirSync(bin, { recursive: true });
point(path.join(bin, "flesh"), path.join(folder, "current/src/ts/main.ts"));
console.log(`${run(path.join(bin, "flesh"), ["--version"], folder)}\n${path.join(bin, "flesh")}\n${place}`);
