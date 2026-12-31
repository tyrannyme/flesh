#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Part } from "./glb.ts";
import type { Clip } from "./rig.ts";
import type { Point } from "./shape.ts";

const began = performance.now();
// `--close=seat` is `--close seat`.
const args = process.argv.slice(2).flatMap((a) => /^(--[a-z]+)=(.*)$/s.exec(a)?.slice(1) ?? [a]);
const values: Record<string, string> = {};
const closes: string[] = [];
const convert = args[0] === "convert";
const linear = convert && args.includes("--linear-colors");
if (linear) args.splice(args.indexOf("--linear-colors"), 1);
if (convert && args.includes("--clip")) values["--clip"] = args.splice(args.indexOf("--clip"), 2)[1] ?? "";
for (let at = 0; (at = args.indexOf("--close")) >= 0; ) closes.push(args.splice(at, 2)[1] ?? "");
// `--psx` may say the fog: `--psx "#22302f,30"`, its colour and how far one sees.
const psx = args.indexOf("--psx");
if (psx >= 0) values["--psx"] = /^#|^,?-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(args[psx + 1] ?? "") ? args.splice(psx, 2)[1]! : (args.splice(psx, 1), "");
for (const flag of ["--only", "--at", "--from", "--beside", "--wireframe"]) {
  const at = args.indexOf(flag);
  if (at >= 0) values[flag] = args.splice(at, 2)[1] ?? "";
}
const stray = args.find((a) => a.startsWith("--") && a !== "--facts" && a !== "--help" && a !== "--version" && a !== "--vox" && a !== "--web" && a !== "--packed" && a !== "--dark" && a !== "--unsigned" && a !== "--triangles");
if (stray) {
  console.error(`There is no ${stray}. There are --close, --only, --from, --at, --beside, --web, --packed, --vox, --unsigned, --dark, --triangles, --wireframe, --psx, --facts and --version. For another view, --from front,left,above.`);
  process.exit(1);
}
if (args.includes("--version")) {
  const read = (name: string) => JSON.parse(fs.readFileSync(new URL(`../../${name}`, import.meta.url), "utf8")) as Record<string, string>;
  // tools/pack.ts leaves this in a copy it made.
  const { commit, date } = fs.existsSync(new URL("../../installed.json", import.meta.url)) ? read("installed.json") : {};
  console.log(`flesh ${read("package.json")["version"]}  ${commit ? `commit ${commit}, ${date}` : "a working copy"}`);
  process.exit(0);
}
const file = args.find((a) => !a.startsWith("-"));
const folder = new URL("../../examples/", import.meta.url);
const examples = (fs.existsSync(folder) ? fs.readdirSync(folder) : []).filter((f) => f.endsWith(".ts")).map((f) => f.slice(0, -3)).sort();
if (!file || args.includes("--help")) {
  console.log(`flesh: a script in, a model out.

  flesh convert chair.glb chair.fbx   writes a new binary FBX. Reverse the arguments to make a GLB
  flesh convert bird.glb fly.fbx --clip fly --linear-colors   one clip with linear vertex colours for Unreal
  flesh chair.ts     writes chair.glb, and chair.png with the model from four sides
  flesh old.glb      shows and measures a finished model. Its picture goes into the folder you are in
  flesh old.glb --facts  what CatKit's automatic checks need to know of a finished model, as JSON
  flesh guide        how to make a model, and every word a script can use. Read it before the first one
  flesh guide moving how to move a Blender script
  flesh guide chair  a script to learn from. There are ${examples.join(", ")}
  flesh --version    which engine this is: another one may make other bytes from the same script

  --close door         also a close-up of one part, or of a place: --close 0.2,0.5,0,0.3 (x, y, z, metres across)
                       say it again for each place you want to see: one run shows them all
  --beside old.glb     also this model above that one, at one scale, and how far they are apart
  --only door,frame    also a picture of these parts alone, to see what the others hide
  --from front,left,30 the extra picture from these sides: front, back, left, right, above, below, or degrees around, where 90 is right
  --triangles          the extra picture in grey clay, with a line around every triangle of the file
  --wireframe faces    polygon edges on clay. Use hard for sharp edges and borders, triangles for every triangle
  --dark               the pictures in a dark room, with one hard shade and a pink and a blue edge of light, as a comic's night has them. Meant for ink and flat colours
  --psx                the pictures as a console of 1998 made them, few and hard pixels, and one more of the model in fog, near, further and far.
                       --psx "#22302f,30" says the fog's colour and how many metres one sees
  --web                write the model for a game that is downloaded: pictures at half their width, and no bumps where they hardly show.
                       A model seen up close says in its script what stays: export const web = { half: false, bumps: true }
  --vox                save the voxel grids of a script together in a MagicaVoxel file
  --packed             write shapes and turns in fewer bytes, for programs that know KHR_mesh_quantization
  --unsigned           leave the word flesh out of the file, where the format has a place for the tool that wrote it
  --at wave            also a clip as a strip of six moments. --at wave,0.4 draws the model at that second, from four sides
                       --at run+aim draws clips of two layers at once
                       with --close, --only or --from, the six moments show that part or that side
`);
  process.exit(args.length && !args.includes("--help") ? 1 : 0);
}
if (file === "convert") {
  const [, source, target] = args;
  try {
    const fromFbx = source && /\.fbx$/i.test(source);
    if (args.length !== 3 || !source || !target || !(fromFbx ? /\.glb$/i.test(target) : /\.glb$/i.test(source) && /\.fbx$/i.test(target)))
      throw new Error("Use flesh convert chair.glb chair.fbx or flesh convert chair.fbx chair.glb.");
    const { readFbx, writeFbx } = await import("./fbx.ts");
    const clip = values["--clip"];
    if (fromFbx && (linear || clip !== undefined)) throw new Error("--clip and --linear-colors are for writing FBX from a GLB.");
    if (clip === "") throw new Error("Name the clip, as in --clip fly.");
    const bytes = fs.readFileSync(source);
    const result = fromFbx ? readFbx(bytes) : writeFbx(bytes, { ...(clip && { clip }), vertexColors: linear ? "linear" : "srgb" });
    fs.writeFileSync(target, result.bytes, { flag: "wx" });
    for (const name of result.missingTextures) console.log(`! Missing picture ${name}`);
    for (const note of result.leftOut) console.log(`! ${note}`);
    console.log(target);
  } catch (error) {
    console.error((error as NodeJS.ErrnoException).code === "EEXIST" ? `${target} already exists. Give the new file another name.` : (error as Error).message);
    process.exit(1);
  }
  process.exit(0);
}
if (file === "guide") {
  const which = path.basename(args[args.indexOf(file) + 1] ?? "guide").replace(/\.(ts|md)$/, "");
  if (which !== "guide" && which !== "moving" && !examples.includes(which)) {
    console.error(`There is no guide "${which}". There are flesh guide, flesh guide moving, and scripts to learn from: ${examples.map((e) => `flesh guide ${e}`).join(", ")}.`);
    process.exit(1);
  }
  process.stdout.write(fs.readFileSync(new URL(examples.includes(which) ? `../../examples/${which}.ts` : `../../docs/${which}.md`, import.meta.url), "utf8"));
  process.exit(0);
}
if (args.includes("--facts")) {
  const { facts } = await import("./facts.ts");
  try {
    if (!/\.glb$/i.test(file) || !fs.existsSync(file)) throw new Error("--facts takes a finished model, a file that ends in .glb.");
    const said = `${JSON.stringify(facts(fs.readFileSync(file)))}\n`;
    await new Promise((done) => process.stdout.write(said, done));
    process.exit(0);
  } catch (error) {
    console.error(`${path.basename(file)}  ${(error as Error).message}`);
    process.exit(1);
  }
}
const { run, steady } = await import("./run.ts");
const { glb } = await import("./glb.ts");
const { FOUR, coarse, foggy, inFog, moments, night, picture, pieces, within } = await import("./picture.ts");
const { png } = await import("./png.ts");
const { voxFile } = await import("./vox.ts");
const { check, flat, kitOf, metres, sockets, standing, strays } = await import("./check.ts");
const { open, read } = await import("./read.ts");
const clock = performance.now.bind(performance);
steady();
try {
  if (!fs.existsSync(file)) throw new Error("There is no such file.");
  const mesh = values["--wireframe"] ?? (args.includes("--triangles") ? "triangles" : undefined);
  if (mesh !== undefined && mesh !== "triangles" && mesh !== "faces" && mesh !== "hard")
    throw new Error("Choose --wireframe triangles, --wireframe faces or --wireframe hard.");
  const done = /\.glb$/i.test(file);
  const [light, packed, unsigned] = ["--web", "--packed", "--unsigned"].map((a) => args.includes(a));
  if (done && args.includes("--vox")) throw new Error("--vox needs the original grids. Build from the script that paints them.");
  if (done && (light || packed || unsigned)) throw new Error(`${light ? "--web" : packed ? "--packed" : "--unsigned"} says how the model of a script is written, and this one is finished. Build it from its script again.`);
  const mist = values["--psx"];
  const [tone, distance] = mist?.startsWith("#") || mist?.startsWith(",") ? mist.split(",", 2) : ["", mist];
  const fog = mist === undefined ? "" : tone || "#22302f";
  const sight = Number(distance || 30);
  if ((tone && !/^#[a-f0-9]{3}(?:[a-f0-9]{3})?$/i.test(tone)) || (mist && (mist.split(",").length > 2 || distance === "")) || !(sight > 0 && Number.isFinite(sight)))
    throw new Error('--psx takes a colour and a distance above 0 in metres, as in --psx "#22302f,30".');
  const { name, parts: still, motion, web, sunk } = done ? { name: path.basename(file, path.extname(file)), parts: read(fs.readFileSync(file)), motion: undefined, web: {}, sunk: 0 } : await run(file);
  const { bytes, triangles, smaller, flat: bare } = glb(name, motion?.parts ?? still, motion, { ...(light ? { web } : {}), packed, unsigned });
  // The pictures show what the file holds.
  const other = light || packed;
  const seen = other ? read(bytes) : still;
  const kit = kitOf(seen);
  const { size, parts: list, notes, ideas } = check(still, motion?.handed || !!motion?.body || undefined, !!motion, sunk);
  const vox = args.includes("--vox") ? voxFile(flat(still), notes, true) : undefined;
  const big = Math.max(...size);
  const room = fog ? foggy(fog) : args.includes("--dark") ? night(big) : {};
  const shown = (one: { width: number; height: number; rgb: Uint8Array }) => png(fog ? coarse(one, fog) : one);
  const image = shown(kit ? pieces(kit, room) : picture(seen, room));
  // A finished model may lie in a folder that is not ours to write in.
  const to = done ? name : path.join(path.dirname(file), name);
  if (!done) fs.writeFileSync(`${to}.glb`, bytes);
  if (vox) fs.writeFileSync(`${to}.vox`, vox);
  fs.writeFileSync(`${to}.png`, image);
  const by = (s: readonly number[]) => s.map((x) => metres(x, big)).join(" × ");
  console.log(`${name}  ${by(size)} m  ${triangles.toLocaleString("en")} triangles  ${((done ? fs.statSync(file).size : bytes.length) / 1024).toFixed(0)} KB  ${(clock() - began).toFixed(0)} ms`);
  if (light) {
    const kept = [...(web.half === false ? ["the width of all pictures"] : []), ...(web.bumps ? ["all bumps"] : [])];
    const left = bare.length ? `left out the bumps of ${bare.join(", ")}${web.bumps === false ? ", as the script says" : ", which hardly show. To keep them: export const web = { bumps: true }"}` : "";
    console.log(`  for the web: ${[smaller.length ? `pictures ${smaller.join(", ")} pixels wide` : "", kept.length ? `kept ${kept.join(" and ")}, as the script says` : "", left].filter(Boolean).join("; ") || "nothing to make smaller"}`);
  }
  {
    const wide = Math.min(28, Math.max(...list.map((p) => p.name.length)));
    for (const p of list.slice(0, 24)) {
      const facts = [`${by(p.size)}`, `from ${metres(p.low, big)} to ${metres(p.high, big)} high`, `${p.triangles.toLocaleString("en")} triangles`, `${p.closed ? "closed" : "open"}${p.pieces > 1 ? `, ${p.pieces} pieces` : ""}`];
      if (p.materials.length) facts.push(p.materials.join(", "));
      if (p.origin.some((x) => x !== 0)) facts.push(`turns at ${p.origin.map((x) => metres(x, big)).join(", ")}`);
      console.log(`  ${p.name.padEnd(wide)}  ${facts.join("  ")}`);
    }
    if (list.length > 24) console.log(`  and ${list.length - 24} more parts`);
  }
  {
    const from = done ? open(fs.readFileSync(file)) : undefined;
    const places = sockets(from?.parts ?? motion?.parts ?? still, [...(from?.skeletons ?? []).flatMap((s) => s.bones), ...(motion?.joints ?? [])]);
    if (places.length) console.log(`  sockets ${places.slice(0, 12).map((p) => `${p.name} at ${p.at.map((x) => metres(x, big)).join(", ")}`).join("; ")}${places.length > 12 ? ` and ${places.length - 12} more` : ""}`);
  }
  const told = (c: Clip) => `${c.loop ? ", looping" : ""}${c.speed === undefined ? "" : `, at ${metres(c.speed)} m/s`}${c.layer === undefined ? "" : `, layer ${c.layer}`}`;
  for (const c of motion?.clips ?? []) {
    const moved = [...new Set(c.tracks.map((t) => t.part.split(".").pop()!))];
    console.log(`  clip ${c.name}  ${metres(motion!.long(c.name))} s${told(c)}  moves ${moved.slice(0, 12).join(", ")}${moved.length > 12 ? ` and ${moved.length - 12} more` : ""}`);
  }
  const ready = done ? open(fs.readFileSync(file)).clips.map((c) => ({ ...c, long: Math.max(0, ...c.tracks.map((t) => t.times[t.times.length - 1] ?? 0)) })) : [];
  for (const c of ready) console.log(`  clip ${c.name}  ${metres(c.long)} s${told(c)}`);
  const drawn = [`${to}.png${kit ? `  each piece from the front, then from the back: ${kit.map((p) => p.name).join(", ")}` : ""}`];
  if (fog) {
    const { far, ...one } = inFog(seen, fog, sight);
    fs.writeFileSync(`${to}-fog.png`, png(one));
    drawn.push(`${to}-fog.png  in fog, seen from ${far.map((d) => metres(d)).join(", ")} m`);
  }

  let parts = seen;
  let strip: Part[][] | undefined;
  if (values["--at"] !== undefined) {
    if (!motion && !ready.length) throw new Error(`--at draws a moment of a clip, and this model has none.${done ? "" : " End it with moving(parts, { clips })."}`);
    const [clip = "", ...rest] = values["--at"].split(",");
    const seconds = Number(rest[0] ?? 0);
    if (rest.length > 1 || !Number.isFinite(seconds)) throw new Error("--at takes a clip, and a second if you like: --at wave,0.4.");
    const nth = ready.findIndex((c) => c.name === clip);
    if (!motion && nth < 0) throw new Error(`There is no clip named ${clip}. The clips are ${ready.map((c) => c.name).join(", ")}.`);
    const long = motion ? motion.long(clip) : ready[nth]!.long;
    const loop = motion ? motion.loops(clip) : ready[nth]!.loop;
    if (seconds < 0 || seconds > long + 1e-6) throw new Error(`--at ${clip},${rest[0]}: the clip is ${metres(long)} s long.`);
    const stand = (at: number) =>
      other && !clip.includes("+") ? read(bytes, { clip: motion!.clips.findIndex((c) => c.name === clip), at }) : motion ? motion.at(clip, at) : read(fs.readFileSync(file), { clip: nth, at });
    // The end of a loop is its start again.
    if (!rest.length) strip = Array.from({ length: 6 }, (_, i) => stand((long * i) / (loop ? 6 : 5)));
    else parts = stand(seconds);
  }
  // A pose is drawn over the ground the model stands on, so a foot that hangs in the air can be seen to.
  const ground = values["--at"] === undefined ? undefined : standing(seen);
  if (strip || closes.length || mesh || ["--only", "--from", "--at"].some((v) => values[v] !== undefined)) {
    const named = (text: string, among: Part[]) => {
      const all = flat(among);
      return text.split(",").flatMap((n) => {
        const found = all.filter((p) => p.name === n || p.name.startsWith(`${n}.`) || p.name.endsWith(`.${n}`));
        if (!found.length) throw new Error(`There is no part named ${n}. The parts are ${all.map((p) => p.name).join(", ")}.`);
        return found;
      });
    };
    const only = (among: Part[]) => (values["--only"] ? named(values["--only"], among).map((p) => ({ name: p.name, shape: p.shape, parts: [] })) : among);
    const framed = (close: string, among: Part[]) => {
      const place = close.split(",").map(Number);
      if (place.length === 4 && place.every(Number.isFinite)) {
        const [x, y, z, wide] = place as [number, number, number, number];
        return { low: [x - wide / 2, y - wide / 2, z - wide / 2] as Point, high: [x + wide / 2, y + wide / 2, z + wide / 2] as Point };
      }
      const near = named(close, among).map((p) => p.shape.bounds);
      const far = (end: "low" | "high", pick: (...x: number[]) => number): Point => [pick(...near.map((b) => b[end][0])), pick(...near.map((b) => b[end][1])), pick(...near.map((b) => b[end][2]))];
      return { low: far("low", Math.min), high: far("high", Math.max) };
    };
    const sides: Record<string, Point> = { front: [0, 0.12, 1], back: [0, 0.12, -1], right: [1, 0.12, 0], left: [-1, 0.12, 0], top: [0, 1, 0.001], above: [0, 1, 0.001], below: [0, -1, 0.001] };
    const from = values["--from"]?.split(",").map((side): Point => {
      const turn = (Number(side) * Math.PI) / 180;
      if (!sides[side] && (!side || !Number.isFinite(turn))) throw new Error(`--from ${side}: it takes front, back, left, right, above, below, or degrees around: --from front,30.`);
      return sides[side] ?? [Math.sin(turn), 0.3, Math.cos(turn)];
    });
    // One row for each close-up. A clip has a row of moments for each side, too.
    // Thin lines need room, so there are two sides and not four.
    const how: Parameters<typeof picture>[1] = { ...(mesh ? { from: [FOUR[0]!, FOUR[2]!], size: 720, wireframe: mesh } : {}), ...(from ? { from } : {}), ...(ground === undefined ? {} : { floor: ground }), ...room };
    const rows = strip
      ? (closes.length ? closes : [undefined]).flatMap((c) => (from ?? [undefined]).map((side) => moments(strip!.map(only), ground, 480, mesh ? { ...room, wireframe: mesh } : room, side, c === undefined ? undefined : strip!.map((now) => framed(c, now)))))
      : closes.length ? closes.map((c) => picture(only(parts), { ...how, frame: framed(c, parts) })) : [picture(only(parts), how)];
    const { width } = rows[0]!;
    const rgb = new Uint8Array(rows.reduce((n, r) => n + r.rgb.length, 0));
    rows.reduce((at, r) => (rgb.set(r.rgb, at), rgb.fill(255, at, at && at + width * 4 * 3), at + r.rgb.length), 0);
    const extra = `${to}-${mesh ?? (values["--at"] && !closes.length && !values["--only"] ? "at" : "close")}.png`;
    fs.writeFileSync(extra, (mesh ? png : shown)({ width, height: rows.reduce((n, r) => n + r.height, 0), rgb }));
    const what = strip ? `${extra}  six moments of ${values["--at"]}, from its start to its end` : extra;
    const each = strip && from && from.length > 1 ? (closes.length ? closes : [""]).flatMap((c) => values["--from"]!.split(",").map((side) => `${c ? `${c} from ` : ""}${side}`)) : closes;
    drawn.push(rows.length > 1 ? `${what}${strip ? "," : " "} rows from the top: ${each.join("; ")}` : what);
  }
  if (motion?.body) {
    // Hands and faces are where a body goes wrong unseen.
    const [clip, second] = values["--at"]?.split(",") ?? [];
    const every = motion.looks(clip, Number(second ?? 0));
    // Cut wider than the picture, so that the ragged edge stays outside.
    const wider = (low: Point, high: Point) => [low.map((x, a) => x - (high[a]! - x) / 4), high.map((x, a) => x + (x - low[a]!) / 4)] as unknown as [Point, Point];
    // A person who has no hands or no head yet is drawn without.
    const views = every.map((l) => ({ ...l, parts: within(l.clip === undefined ? seen : motion.at(l.clip, l.at), ...wider(l.low, l.high)) })).filter((l) => l.parts.length);
    const rows = views.map((l) => picture(l.parts, { size: 320, from: l.from, frame: l, bare: true }));
    if (rows.length) {
      const rgb = new Uint8Array(rows.reduce((n, r) => n + r.rgb.length, 0));
      rows.reduce((at, r) => (rgb.set(r.rgb, at), at + r.rgb.length), 0);
      fs.writeFileSync(`${to}-hands.png`, png({ width: rows[0]!.width, height: rows.reduce((n, r) => n + r.height, 0), rgb }));
      drawn.push(`${to}-hands.png  rows from the top: ${views.map((l) => `${l.bone}${l.clip === undefined ? "" : ` at ${+l.at.toFixed(2)} s of ${l.clip}`} (${l.what === "hand" ? "palm, back, thumb side, front" : "front and sides"})`).join("; ")}`);
    }
  }
  if (values["--beside"] !== undefined) {
    const { both, differs } = await import("./beside.ts");
    const old = values["--beside"];
    if (!/\.glb$/i.test(old) || !fs.existsSync(old)) throw new Error(`--beside ${old}: it takes a finished model, a file that ends in .glb.`);
    const theirs = read(fs.readFileSync(old));
    fs.writeFileSync(`${to}-beside.png`, png(both(still, theirs)));
    drawn.push(`${to}-beside.png  yours above, ${path.basename(old)} below`);
    for (const line of differs(still, theirs, path.basename(old), motion?.joints)) console.log(line);
  }
  for (const line of motion?.meant ?? []) console.log(`~ unnatural on purpose: ${line}`);
  for (const note of [...notes, ...(motion ? [...motion.notes, ...strays(motion)] : [])]) console.log(`! ${note}`);
  if (!done) for (const idea of ideas) console.log(`? ${idea}`);
  console.log(`${done ? "" : `${to}.glb\n`}${vox ? `${to}.vox\n` : ""}${drawn.join("\n")}`);
} catch (error) {
  const { explain } = await import("./help.ts");
  const e = error as Error;
  // Where it went wrong in the script or in a file that it imports, and then where the script asked for that.
  const engine = fileURLToPath(new URL("./", import.meta.url));
  const home = path.dirname(path.resolve(file));
  const places = (e.stack ?? "").split("\n").flatMap((l) => {
    const [, at, line] = /((?:file:\/\/|[A-Za-z]:[\\/]|\/).*?\.[cm]?[jt]s)(?:\?[^:]*)?:(\d+)(?::\d+)?\)?$/.exec(l) ?? [];
    if (!at) return [];
    const full = at.startsWith("file:") ? fileURLToPath(at) : path.normalize(at);
    return full.startsWith(engine) || full.includes("node_modules") ? [] : [{ name: path.relative(home, full).replaceAll("\\", "/"), line }];
  });
  const own = places.find((p) => p.name === path.basename(file));
  const [first] = places;
  const where = !first ? path.basename(file) : `${first.name}:${first.line}${own && own.name !== first.name ? `, from ${own.name}:${own.line}` : ""}`;
  console.error(`${where}  ${explain(e)}`);
  if (process.env["FLESH_TRACE"]) console.error(e);
  process.exit(1);
}
