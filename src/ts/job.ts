import { registerHooks, stripTypeScriptTypes } from "node:module";
import { format, inspect } from "node:util";
import { check, sunkOf, sockets, flat, metres, strays, type Report } from "./check.ts";
import { glb, revised, type Part } from "./glb.ts";
import { explain } from "./help.ts";
import { editable } from "./model.ts";
import { Moving } from "./motion.ts";
import { unpng } from "./png.ts";
import { open, opened, read } from "./read.ts";
import { steady } from "./run.ts";
import { partsOf } from "./script.ts";
import { Shape } from "./shape.ts";
import { voxFile } from "./vox.ts";
import { beside } from "./text.ts";

/** A script from a program that keeps its models somewhere else than in files. */
export interface Job {
  /** What the model is called in its file. */
  name: string;
  /** TypeScript. */
  script: string;
  /** What it may import besides flesh: TypeScript by name, written as "crates" or "./crates.ts". */
  modules?: Record<string, string>;
  /** Colours by name, which it imports from "pack". */
  palette?: Record<string, string>;
  /** PNG pictures by name, which it imports from "pack". */
  references?: Record<string, Uint8Array>;
  /** A finished GLB to ask about. The script imports it from "model", and exports nothing. */
  model?: Uint8Array;
  /** A finished GLB to change, in the place of `model`. Import its shapes from "model" and export moving(model, { parts, clips }) to keep its movement. */
  change?: Uint8Array;
  /** Original compressed views kept in change alongside PNG copies made by the host. */
  originalImages?: { image: number; bufferView: number; mimeType: "image/jpeg" | "image/webp" }[];
}

export interface Done {
  /** None for a question. */
  glb?: Uint8Array;
  /** A MagicaVoxel scene when the exported shapes contain voxel grids that fit. */
  vox?: Uint8Array;
  report?: Report;
  /** What it said with console.log, the last 4,000 characters. */
  printed: string;
  /** The modules it used, straight or through another. */
  modules: string[];
}

/** What went wrong in a script: `message` says where and what to write instead. */
export class Wrong extends Error {
  readonly printed: string;
  constructor(message: string, printed: string) {
    super(message);
    this.printed = printed;
  }
}

/** A picture to take colours from. */
class Picture {
  readonly width: number;
  readonly height: number;
  readonly png: Uint8Array;
  #rgba: Uint8Array;
  #colors: string[] = [];
  constructor(file: Uint8Array) {
    const { width, height, rgba } = unpng(file);
    this.width = width;
    this.height = height;
    this.#rgba = rgba;
    this.png = new Uint8Array(file);
  }
  /** The colour at a place, from 0, 0 at the bottom left to 1, 1 at the top right. Nothing where the picture is clear. */
  at(across: number, up: number): string | undefined {
    const place = (part: number, count: number) => Math.min(count - 1, Math.max(0, Math.floor(part * count)));
    const k = (place(1 - up, this.height) * this.width + place(across, this.width)) * 4;
    if (!(across >= 0 && across <= 1 && up >= 0 && up <= 1) || this.#rgba[k + 3]! < 128) return undefined;
    const rgb = () => "#" + (0x1000000 + (this.#rgba[k]! << 16) + (this.#rgba[k + 1]! << 8) + this.#rgba[k + 2]!).toString(16).slice(1);
    return this.#rgba.length <= 262144 ? (this.#colors[k / 4] ??= rgb()) : rgb();
  }
}

const words = new URL("./index.ts", import.meta.url).href;
const engine = new URL("./", import.meta.url).href;
const here = import.meta.url;
/** The addresses of what is not in a file. */
const own = "flesh-job:";
const most = 4000;

let now: Job | undefined;
let used = new Set<string>();
let said = "";
/** What "pack" and "model" give. Read by the two modules below, and by nothing a script can reach. */
export const given: { pack: object; model: Record<string, unknown> } = { pack: {}, model: {} };

const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]);

/** Where an import of a script leads. It is one of a few things, and never a file. */
function leads(name: string): string {
  if (name === "flesh") return words;
  if (name === "pack") return `${own}pack`;
  if (name === "model") {
    if (now!.model || now!.change) return `${own}model`;
    throw new Error('Only a script about a saved model can import "model". A script that builds one has to make every part itself.');
  }
  const plain = name.replace(/^\.\//, "").replace(/\.[jt]s$/, "");
  if (Object.hasOwn(now!.modules ?? {}, plain)) {
    used.add(plain);
    return `${own}module/${plain}.ts`;
  }
  const modules = Object.keys(now!.modules ?? {}).sort();
  throw new Error(`A script can't import ${JSON.stringify(name)}. It can import ${list(["flesh", "pack", ...modules].map((m) => JSON.stringify(m)))}${modules.length ? "" : ", as there are no modules yet"}. Files, the network and Node are out of reach.`);
}

/** The line of a script or a module that imports this. */
function asks(name: string, from: string): string {
  const text = (from === `${own}script.ts` ? now!.script : now!.modules?.[/module\/(\w+)\.ts$/.exec(from)?.[1] ?? ""]) ?? "";
  const line = text.split("\n").findIndex((l) => l.includes(`"${name}"`) || l.includes(`'${name}'`)) + 1;
  return line ? `${from}:${line}` : "";
}

registerHooks({
  resolve(name, context, next) {
    if (!now || context.parentURL?.startsWith(engine)) return name.startsWith(own) ? { url: name, shortCircuit: true } : next(name, context);
    if (context.parentURL === `${own}pack` || context.parentURL === `${own}model`) return { url: here, shortCircuit: true };
    try {
      return { url: leads(name), shortCircuit: true };
    } catch (error) {
      throw Object.assign(error as Error, { where: asks(name, context.parentURL ?? "") });
    }
  },
  load(url, context, next) {
    if (!url.startsWith(own)) return next(url, context);
    const what = url.slice(own.length);
    const names = Object.keys(given.model).filter((n) => n !== "default");
    const source =
      what === "pack" ? `import { given } from "job"; export const { palette, references } = given.pack;`
      : what === "model" ? `import { given } from "job"; export default given.model.default; export const { ${names.join(", ")} } = given.model;`
      : plain(url, what === "script.ts" ? now!.script : now!.modules![what.slice(7, -3)]!);
    return { format: "module", source, shortCircuit: true };
  },
});

/** TypeScript without its types, every word where it was. */
function plain(url: string, code: string): string {
  try {
    return stripTypeScriptTypes(code);
  } catch (error) {
    // Node writes the line above the message, after the name of a file there isn't.
    const line = /^[^\n]*:(\d+)\n/.exec((error as Error).stack ?? "")?.[1];
    throw Object.assign(error as Error, line && { where: `${url}:${line}` });
  }
}

/** Where a name is declared for the second time, which the error itself doesn't say. */
function twice(error: Error, job: Job): string {
  const name = /^Identifier '([\w$]+)' has already been declared/.exec(error.message)?.[1];
  if (!name) return "";
  const again = new RegExp(`^\\s*(?:export\\s+)?(?:const|let|var|function|class)\\s+${name.replaceAll("$", "\\$")}\\b|^\\s*import\\b.*\\b${name.replaceAll("$", "\\$")}\\b`);
  for (const [at, code] of [["script", job.script], ...Object.entries(job.modules ?? {}).map(([module, text]) => [`module/${module}`, text])] as const) {
    const found = code.split("\n").flatMap((text, k) => (again.test(text) ? [k + 1] : []));
    if (found.length > 1) return `${own}${at}.ts:${found[1]}`;
  }
  return "";
}

/** Leaves a script nothing but the language and the engine: no files, no network, no other programs, and no clock. */
function shut(): void {
  // Node's own code keeps what it needs of these.
  for (const name of ["process", "fetch", "WebSocket", "EventSource", "Request", "Response", "XMLHttpRequest", "BroadcastChannel", "navigator", "localStorage", "sessionStorage", "crypto", "Crypto", "performance", "require", "module", "gc", "Worker"]) {
    delete (globalThis as Record<string, unknown>)[name];
    if (name in globalThis) Object.defineProperty(globalThis, name, { value: undefined });
  }
}

/** Every shape of a finished model by the name of its part, and what is in the file besides. */
function asked(file: Uint8Array, change = false): Record<string, unknown> {
  const parts = read(file);
  const { clips, skeletons, parts: tree } = open(file);
  const bones = skeletons.flatMap((s) => s.bones);
  const long = (c: (typeof clips)[number]) => Math.max(0, ...c.tracks.map((t) => t.times[t.times.length - 1] ?? 0));
  return {
    default: editable(file, {}, !change),
    parts: check(parts).parts,
    clips: clips.map((c) => ({ name: c.name, loop: c.loop, ...(c.speed !== undefined && { speed: c.speed }), ...(c.layer !== undefined && { layer: c.layer }), seconds: +long(c).toFixed(4), moves: [...new Set(c.tracks.map((t) => t.part))] })),
    bones,
    sockets: sockets(tree, bones),
  };
}

// A material may have moved to a new slot. Match the actual PNG bytes, never its name alone.
function restorePictures(input: Uint8Array, result: Uint8Array, originals: NonNullable<Job["originalImages"]>) {
  const before = opened(input);
  const { json, data, view } = opened(result);
  const chunks = [data];
  let size = data.length;
  const pictures = originals.map(({ image, bufferView, mimeType }) => ({
    png: before.view(before.json.images[image].bufferView).bytes,
    name: before.json.images[image].name, bytes: before.view(bufferView).bytes, mimeType,
  }));
  for (const [index, image] of (json.images ?? []).entries()) {
    if (image.mimeType !== "image/png" || image.bufferView === undefined) continue;
    const png = view(image.bufferView).bytes;
    const matches = pictures.filter((p) => p.png.length === png.length && p.png.every((b, i) => b === png[i]));
    const old = matches.find((p) => p.name === image.name) ?? matches[0];
    if (!old) continue;
    image.bufferView = json.bufferViews.push({ buffer: 0, byteOffset: size, byteLength: old.bytes.length }) - 1;
    image.mimeType = old.mimeType;
    const pad = new Uint8Array(-old.bytes.length & 3);
    chunks.push(old.bytes, pad);
    size += old.bytes.length + pad.length;
    if (old.mimeType === "image/webp") {
      for (const texture of json.textures ?? []) if (texture.source === index) {
        (texture.extensions ??= {}).EXT_texture_webp = { source: index };
        delete texture.source;
      }
      for (const list of ["extensionsUsed", "extensionsRequired"])
        if (!(json[list] ??= []).includes("EXT_texture_webp")) json[list].push("EXT_texture_webp");
    }
  }
  json.buffers[0].byteLength = size;
  return revised(json, chunks, size);
}

/** What the old model had that the new one lost: clips, sockets, a skeleton. A script can also choose to export just the shapes. */
function lost(old: Uint8Array, made: Uint8Array): string[] {
  const [had, has] = [old, made].map((file) => {
    const { clips, skeletons, parts } = open(file);
    const bones = skeletons.flatMap((s) => s.bones);
    return { clips: clips.map((c) => c.name), sockets: sockets(parts, bones).map((s) => s.name), bones };
  }) as [{ clips: string[]; sockets: string[]; bones: string[] }, { clips: string[]; sockets: string[]; bones: string[] }];
  const gone = (a: string[], b: string[]) => a.filter((name) => !b.includes(name));
  const some = (names: string[]) => (names.length > 8 ? `${names.slice(0, 8).join(", ")} and ${names.length - 8} more` : list(names));
  const [clips, places] = [gone(had.clips, has.clips), gone(had.sockets, has.sockets)];
  return [
    ...(clips.length ? [`The saved model moves in ${clips.length > 1 ? "the clips" : "the clip"} ${some(clips)}, and this one doesn't. To keep the old clips, export moving(model, { parts }) with only the changed parts.`] : []),
    ...(had.bones.length && !has.bones.length && !clips.length ? ["The saved model has a skeleton, and this one has none. To keep the bones, export moving(model, { parts }) with only the changed parts."] : []),
    ...(places.length ? [`The saved model has ${places.length > 1 ? "the sockets" : "the socket"} ${some(places)}, and this one doesn't. Put ${places.length > 1 ? "them" : "it"} back with socket([x, y, z]): import { sockets } from "model" says where.`] : []),
  ];
}

const print = (...values: unknown[]) => {
  // A script in a loop can say more than there is room for.
  said = `${said}${format(...values)}\n`.slice(-most * 2);
};
const printed = () => {
  const all = said.trimEnd();
  return all.length > most ? `…${all.slice(1 - most)}` : all;
};

/** What went wrong and where: the line of the script, and that of the module it called when it went wrong there. */
function wrong(error: Error, job: Job): string {
  const places = [...`${(error as { where?: string }).where || twice(error, job)}\n${error.stack ?? ""}`.matchAll(/flesh-job:(script|module\/(\w+))\.ts:(\d+)/g)].map(([, , module, line]) => ({ module, line: Number(line) }));
  const [first] = places;
  const what = explain(error).replaceAll(/flesh-job:(?:module\/)?(\w+)\.ts/g, "$1");
  if (!first) return what;
  const text = ((first.module ? job.modules?.[first.module] : job.script) ?? "").split("\n")[first.line - 1]?.trim() ?? "";
  const from = first.module && places.find((p) => !p.module);
  return `${first.module ? `Module ${first.module}, line ${first.line}` : `Line ${first.line}`}: ${what}${text && `\n  ${first.line} | ${text.slice(0, 160)}`}${from ? `\n  called from line ${from.line} of the script` : ""}`;
}

/**
 * Runs a script that is not in a file. For a process of its own, and once in it: it takes away what a script has no need of, and
 * whoever started it ends it when it takes too long.
 */
export async function job(what: Job): Promise<Done> {
  if (now) throw new Error("A process runs one job. Start another for the next one.");
  const { palette = {}, references = {}, model, change } = what;
  if (model && change) throw new Error("A job asks about a model or changes it: give it model or change, and not both.");
  Object.defineProperty(Shape.prototype, inspect.custom, {
    value(this: Shape) {
      const { low, high } = this.bounds;
      const by = (p: readonly number[]) => p.map((x) => metres(x, Math.max(...this.size))).join(", ");
      return `Shape { size: [${by(this.size)}], low: [${by(low)}], high: [${by(high)}] }`;
    },
  });
  given.pack = {
    palette: named("palette", "colour", palette),
    references: named("references", "picture", Object.fromEntries(Object.entries(references).map(([name, file]) => [name, new Picture(file)]))),
  };
  if (model) given.model = asked(model);
  if (change) given.model = asked(change, true);
  beside(undefined);
  steady();
  now = what;
  shut();
  for (const say of ["log", "info", "warn", "error", "debug", "dir", "table", "trace"] as const) console[say] = print;
  try {
    const result = (await import(`${own}script.ts`)) as { default?: unknown; sunk?: unknown };
    if (model && Object.keys(result).length) throw new Error("A question about a model cannot export anything. Print the answer with console.log or use a change to export a model.");
    const { default: made, sunk } = result;
    const answer = { printed: printed(), modules: [...used].sort() };
    if (model) return answer;
    const parts: Part[] = partsOf(made, what.name);
    const { bytes } = made instanceof Moving ? glb(what.name, made.parts, made) : glb(what.name, parts);
    const report = check(parts, undefined, undefined, sunkOf(sunk, parts));
    if (made instanceof Moving) report.notes.push(...made.meant.map((m) => `Unnatural on purpose: ${m}`), ...made.notes, ...strays(made));
    if (change) report.notes.push(...lost(change, bytes));
    const vox = voxFile(flat(parts), report.notes);
    return { ...answer, glb: change && what.originalImages?.length ? restorePictures(change, bytes, what.originalImages) : bytes, ...(vox && { vox }), report };
  } catch (thrown) {
    const error = thrown instanceof Error ? thrown : new Error(`The script threw ${format(thrown)}.`);
    throw new Wrong(wrong(error, what), printed());
  }
}

/** Things by name that say which names there are when a script asks for another. */
function named<T>(what: string, kind: string, things: Record<string, T>): Record<string, T> {
  return new Proxy(things, {
    get(from, name) {
      if (typeof name === "symbol" || Object.hasOwn(from, name) || name in Object.prototype || name === "toJSON" || name === "then") return Reflect.get(from, name) as T;
      const names = Object.keys(from);
      throw new Error(`There is no ${kind} ${JSON.stringify(name)} in ${what}. ${names.length ? `There is ${list(names)}.` : `This model was given no ${what}.`}`);
    },
  });
}
