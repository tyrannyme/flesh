import fs from "node:fs";

/** A mesh as flat numbers, the way the kernel takes it. */
export interface Mesh {
  co: Float64Array;
  starts: Int32Array;
  corners: Int32Array;
  layers: Layer[];
}

/** Named data on a mesh. `on` is 0 for vertices, 1 for faces and 2 for face corners. */
export interface Layer {
  id: number;
  on: 0 | 1 | 2;
  width: number;
  mixes: boolean;
  data: Float64Array;
}

export const COLOR = 1;
export const UV = 2;
export const CREASE = 3;
export const MATERIAL = 4;
export const SHARP = 5;
export const NORMAL = 6;
/** On vertices: one number for each bone of the skeleton. */
export const WEIGHT = 8;
/** On vertices: x, y and z of how far each morph moves it. */
export const MORPH = 9;
/** On faces: which object of a finished file each belongs to. */
export const OBJECT = 10;
/** On corners of imported meshes: separate UVs for finish, normal and glow. */
export const MAPS = 11;

export const op = { box: 1, lathe: 2, sweep: 3, prism: 4, ico: 5, loft: 6, voxels: 7, vox: 8, bevel: 10, boolean: 30, export: 20, measure: 21, draw: 22, unwrap: 23, judge: 24, worn: 25, finish: 26, drape: 27, feet: 28, follow: 43, remesh: 44, relax: 45, simplify: 46, subdivide: 48, crossing: 49, facts: 50, flush: 51, png: 52, unpng: 53, thin: 54, handOver: 55, pierced: 56, card: 57, crown: 58, lit: 59, led: 60, blend: 61, reopen: 62, steep: 63, half: 64, sunlit: 65, lines: 66, hull: 67, comic: 68, ride: 69, textureUV: 74, expression: 77, bind: 79, fitPerson: 80, heap: 81, heapCrossings: 82, paintEdges: 88, faceGroups: 89, faceCenters: 90, section: 91, weld: 93 } as const;

interface Exports {
  memory: WebAssembly.Memory;
  __wasm_call_ctors(): void;
  blood_alloc(size: number, align: number): number;
  blood_free(at: number, size: number): void;
  flesh_call(op: number, f: number, fn: number, i: number, inn: number): number;
  flesh_sheet_pixel(x: number, y: number, z: number, nx: number, nz: number, tall: number, fw: number, fh: number, sw: number, sh: number, bw: number, bh: number): number;
  flesh_sin(x: number): number;
  flesh_cos(x: number): number;
  flesh_tan(x: number): number;
  flesh_asin(x: number): number;
  flesh_acos(x: number): number;
  flesh_exp(x: number): number;
  flesh_ln(x: number): number;
  flesh_pow(x: number, y: number): number;
  flesh_atan2(y: number, x: number): number;
}

let module: WebAssembly.Module | undefined;
let live: Exports | undefined;
let answer: Reply | undefined;
let refusal = "";

/** Gives the engine its WebAssembly file where there is no disk to read it from, as in a browser. */
export function load(bytes: Uint8Array<ArrayBuffer>): void {
  module = new WebAssembly.Module(bytes);
  live = undefined;
}

/** The kernel, started on first use and again after a trap, which leaves its memory unusable. */
function kernel(): Exports {
  if (live) return live;
  module ??= new WebAssembly.Module(fs.readFileSync(new URL("../../flesh.wasm", import.meta.url)));
  const instance = new WebAssembly.Instance(module, {
    env: {
      host_reply(f: number, fn: number, i: number, inn: number, b: number, bn: number) {
        const memory = live!.memory.buffer;
        answer = new Reply(
          new Float64Array(memory, f >>> 0, fn).slice(),
          new Int32Array(memory, i >>> 0, inn).slice(),
          new Uint8Array(memory, b >>> 0, bn).slice(),
        );
      },
      host_refuse(at: number, size: number) {
        refusal = new TextDecoder().decode(new Uint8Array(live!.memory.buffer, at >>> 0, size));
      },
    },
  });
  live = instance.exports as unknown as Exports;
  live.__wasm_call_ctors();
  return live;
}

export class Reply {
  private fat = 0;
  private iat = 0;
  readonly f: Float64Array;
  readonly i: Int32Array;
  readonly bytes: Uint8Array;
  constructor(f: Float64Array, i: Int32Array, bytes: Uint8Array) {
    this.f = f;
    this.i = i;
    this.bytes = bytes;
  }
  int = () => this.i[this.iat++]!;
  num = () => this.f[this.fat++]!;
  /** What has not been read yet. */
  rest = () => ({ f: this.f.subarray(this.fat), i: this.i.subarray(this.iat) });
  private ints = (n: number) => this.i.subarray(this.iat, (this.iat += n));
  private nums = (n: number) => this.f.subarray(this.fat, (this.fat += n));
  mesh(): Mesh {
    const [nv, nf, nc, nl] = this.ints(4) as unknown as [number, number, number, number];
    const mesh: Mesh = { co: this.nums(nv * 3), starts: this.ints(nf + 1), corners: this.ints(nc), layers: [] };
    for (let k = 0; k < nl; k++) {
      const [id, on, width, mixes] = this.ints(4) as unknown as [number, 0 | 1 | 2, number, number];
      mesh.layers.push({ id, on, width, mixes: mixes !== 0, data: this.nums([nv, nf, nc][on]! * width) });
    }
    return mesh;
  }
}

/** Plain numbers, then bytes, four in each number, as the kernel reads them. */
export function withBytes(ints: readonly number[], bytes: Uint8Array): Int32Array {
  const all = new Int32Array(ints.length + ((bytes.length + 3) >> 2));
  all.set(ints);
  new Uint8Array(all.buffer).set(bytes, ints.length * 4);
  return all;
}

/** Runs one operation. Meshes go after the plain numbers, and `more` numbers after the meshes. */
export function call(what: number, floats: ArrayLike<number>, ints: ArrayLike<number>, meshes: Mesh[] = [], more: Float64Array[] = []): Reply {
  let fn = floats.length + more.reduce((n, x) => n + x.length, 0);
  let inn = ints.length;
  for (const m of meshes) {
    fn += m.co.length;
    inn += 4 + m.starts.length + m.corners.length + 4 * m.layers.length;
    for (const l of m.layers) fn += l.data.length;
  }
  const k = kernel();
  const fp = k.blood_alloc(fn * 8 || 8, 16) >>> 0;
  const ip = k.blood_alloc(inn * 4 || 4, 16) >>> 0;
  if (!fp || !ip) throw new Error("This model needs more than the 4 GB the engine can use. Make it from fewer pieces.");
  const f = new Float64Array(k.memory.buffer, fp, fn);
  const i = new Int32Array(k.memory.buffer, ip, inn);
  f.set(floats);
  i.set(ints);
  let fat = floats.length;
  let iat = ints.length;
  for (const m of meshes) {
    i.set([m.co.length / 3, m.starts.length - 1, m.corners.length, m.layers.length], iat);
    i.set(m.starts, (iat += 4));
    i.set(m.corners, (iat += m.starts.length));
    iat += m.corners.length;
    f.set(m.co, fat);
    fat += m.co.length;
    for (const l of m.layers) {
      i.set([l.id, l.on, l.width, l.mixes ? 1 : 0], iat);
      iat += 4;
      f.set(l.data, fat);
      fat += l.data.length;
    }
  }
  for (const x of more) {
    f.set(x, fat);
    fat += x.length;
  }
  answer = undefined;
  refusal = "";
  let failed: number;
  try {
    failed = k.flesh_call(what, fp, fn, ip, inn);
  } catch (error) {
    live = undefined;
    throw new Error(`The engine stopped inside operation ${what}. This is a bug in the engine, not in the script.`, { cause: error });
  }
  k.blood_free(fp, fn * 8 || 8);
  k.blood_free(ip, inn * 4 || 4);
  if (failed || !answer) throw new Error(refusal || "The engine gave no answer.");
  return answer;
}

type Maths = "sin" | "cos" | "tan" | "asin" | "acos" | "exp" | "ln" | "pow" | "atan2";
/** A paint function calls these millions of times, so each is written out: a call through a name costs more than the maths. */
const MATHS: { [name in Maths]: (x: number, y?: number) => number } = {
  sin: (x) => (live ?? kernel()).flesh_sin(x),
  cos: (x) => (live ?? kernel()).flesh_cos(x),
  tan: (x) => (live ?? kernel()).flesh_tan(x),
  asin: (x) => (live ?? kernel()).flesh_asin(x),
  acos: (x) => (live ?? kernel()).flesh_acos(x),
  exp: (x) => (live ?? kernel()).flesh_exp(x),
  ln: (x) => (live ?? kernel()).flesh_ln(x),
  pow: (x, y) => (live ?? kernel()).flesh_pow(x, y!),
  atan2: (x, y) => (live ?? kernel()).flesh_atan2(x, y!),
};
/** The kernel's own maths, the same on every computer. */
export const maths = (name: Maths) => MATHS[name];

/** The same scalar operation for every place a paint function asks about. */
export const sheetPixel = () => kernel().flesh_sheet_pixel;
