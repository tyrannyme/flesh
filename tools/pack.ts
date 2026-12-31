// Puts all that a script needs, besides Node, into one folder: node tools/pack.ts OUT [COMMIT DATE]. Build flesh.wasm first.
// Releases and tools/install.ts give that folder away. The licences of Blood's own code, which is in flesh.wasm, come along.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const [out, commit, date] = process.argv.slice(2);
if (!out) throw new Error("node tools/pack.ts OUT [COMMIT DATE]");
const repo = path.resolve(import.meta.dirname, "..");
const parts = ["src/ts", "src/fonts", "src/human", "examples", "docs/guide.md", "docs/moving.md", "docs/fbx-write.md", "docs/fbx-read.md", "flesh.wasm", "LICENSE"];

if (fs.existsSync(out)) throw new Error(`${out} is there already.`);
for (const part of parts) fs.cpSync(path.join(repo, part), path.join(out, part), { recursive: true, filter: (file) => !/\.(glb|png|vox)$/.test(file) });
const { name, version, description, license, type, exports, bin, engines } = JSON.parse(fs.readFileSync(path.join(repo, "package.json"), "utf8")) as Record<string, unknown>;
fs.writeFileSync(path.join(out, "package.json"), `${JSON.stringify({ name, version, description, license, type, exports, bin, engines }, null, 2)}\n`);
if (commit) fs.writeFileSync(path.join(out, "installed.json"), `${JSON.stringify({ commit, date })}\n`);
fs.chmodSync(path.join(out, "src/ts/main.ts"), 0o755);
fs.writeFileSync(path.join(out, "flesh.cmd"), '@node "%~dp0src\\ts\\main.ts" %*\r\n');
const blood = path.join(process.env["BLOOD_HOME"] ?? path.join(os.homedir(), ".blood"), "default");
for (const [from, to] of [["LICENSE", "LICENSE-blood.txt"], ["UNICODE-LICENSE.txt", "LICENSE-unicode.txt"]] as const) fs.copyFileSync(path.join(blood, from), path.join(out, to));
