// Packs the base body that `human()` starts from: node tools/human.ts MAKEHUMAN/data src/human/human.bin
//
// What it reads is data of the MakeHuman project, released as CC0: 3dobjs/base.obj, rigs/default.mhskel, rigs/default_weights.mhw and the shape
// targets. Its programs are under the AGPL, and nothing of them is used here. The files are described by their own words: a target is a list of
// points and how far each moves, in tenths of a metre.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import type { BuildFeature, FaceFeature, Movement } from "../src/ts/human.ts";

const [data, out] = process.argv.slice(2);
if (!data || !out) throw new Error("node tools/human.ts MAKEHUMAN/data OUT");
type P = [number, number, number];

/** For every word of `human`, the target below 0 and the one above. `*` stands for l and r, whose sum it is. */
const FACE: { [word in FaceFeature]: [string, string] } = {
  headWidth: ["head/head-scale-horiz-decr", "head/head-scale-horiz-incr"], headHeight: ["head/head-scale-vert-decr", "head/head-scale-vert-incr"],
  headDepth: ["head/head-scale-depth-decr", "head/head-scale-depth-incr"], headBack: ["head/head-back-scale-depth-decr", "head/head-back-scale-depth-incr"],
  headFat: ["head/head-fat-decr", "head/head-fat-incr"], headOval: ["", "head/head-oval"], headRound: ["", "head/head-round"], headSquare: ["", "head/head-square"],
  headLong: ["", "head/head-rectangular"], headHeart: ["", "head/head-invertedtriangular"], headDiamond: ["", "head/head-diamond"], headTriangle: ["", "head/head-triangular"],
  foreheadHeight: ["forehead/forehead-scale-vert-decr", "forehead/forehead-scale-vert-incr"], foreheadOut: ["forehead/forehead-trans-backward", "forehead/forehead-trans-forward"],
  foreheadRound: ["forehead/forehead-nubian-decr", "forehead/forehead-nubian-incr"], temples: ["forehead/forehead-temple-decr", "forehead/forehead-temple-incr"],
  browUp: ["eyebrows/eyebrows-trans-down", "eyebrows/eyebrows-trans-up"], browOut: ["eyebrows/eyebrows-trans-backward", "eyebrows/eyebrows-trans-forward"], browAngle: ["eyebrows/eyebrows-angle-down", "eyebrows/eyebrows-angle-up"],
  eyeSize: ["eyes/*-eye-scale-decr", "eyes/*-eye-scale-incr"], eyeUp: ["eyes/*-eye-trans-down", "eyes/*-eye-trans-up"], eyesApart: ["eyes/*-eye-trans-in", "eyes/*-eye-trans-out"],
  eyeOpen: ["eyes/*-eye-height2-decr", "eyes/*-eye-height2-incr"], eyeOpenInner: ["eyes/*-eye-height1-decr", "eyes/*-eye-height1-incr"], eyeOpenOuter: ["eyes/*-eye-height3-decr", "eyes/*-eye-height3-incr"],
  eyeInnerUp: ["eyes/*-eye-corner1-down", "eyes/*-eye-corner1-up"], eyeOuterUp: ["eyes/*-eye-corner2-down", "eyes/*-eye-corner2-up"], eyeInnerWide: ["eyes/*-eye-push1-in", "eyes/*-eye-push1-out"], eyeOuterWide: ["eyes/*-eye-push2-in", "eyes/*-eye-push2-out"],
  eyeFoldUp: ["eyes/*-eye-eyefold-down", "eyes/*-eye-eyefold-up"], eyeFoldRound: ["eyes/*-eye-eyefold-concave", "eyes/*-eye-eyefold-convex"], eyeFoldAngle: ["eyes/*-eye-eyefold-angle-down", "eyes/*-eye-eyefold-angle-up"],
  epicanthus: ["eyes/*-eye-epicanthus-out", "eyes/*-eye-epicanthus-in"], eyeBags: ["eyes/*-eye-bag-decr", "eyes/*-eye-bag-incr"],
  cheekbones: ["cheek/*-cheek-bones-decr", "cheek/*-cheek-bones-incr"], cheeks: ["cheek/*-cheek-volume-decr", "cheek/*-cheek-volume-incr"], cheeksUp: ["cheek/*-cheek-trans-down", "cheek/*-cheek-trans-up"], cheeksInner: ["cheek/*-cheek-inner-decr", "cheek/*-cheek-inner-incr"],
  noseWidth: ["nose/nose-scale-horiz-decr", "nose/nose-scale-horiz-incr"], noseHeight: ["nose/nose-scale-vert-decr", "nose/nose-scale-vert-incr"], noseDepth: ["nose/nose-scale-depth-decr", "nose/nose-scale-depth-incr"],
  noseUp: ["nose/nose-trans-down", "nose/nose-trans-up"], noseOut: ["nose/nose-trans-backward", "nose/nose-trans-forward"], noseBridge: ["nose/nose-width1-decr", "nose/nose-width1-incr"], noseMiddle: ["nose/nose-width2-decr", "nose/nose-width2-incr"],
  noseWings: ["nose/nose-width3-decr", "nose/nose-width3-incr"], nostrils: ["nose/nose-nostrils-width-decr", "nose/nose-nostrils-width-incr"], nostrilsUp: ["nose/nose-nostrils-angle-down", "nose/nose-nostrils-angle-up"], noseFlare: ["nose/nose-flaring-decr", "nose/nose-flaring-incr"],
  noseTipUp: ["nose/nose-point-down", "nose/nose-point-up"], noseTipWidth: ["nose/nose-point-width-decr", "nose/nose-point-width-incr"], noseBaseUp: ["nose/nose-base-down", "nose/nose-base-up"], noseHump: ["nose/nose-hump-decr", "nose/nose-hump-incr"],
  noseCurve: ["nose/nose-curve-concave", "nose/nose-curve-convex"], noseGreek: ["nose/nose-greek-decr", "nose/nose-greek-incr"], noseFull: ["nose/nose-volume-decr", "nose/nose-volume-incr"],
  mouthWidth: ["mouth/mouth-scale-horiz-decr", "mouth/mouth-scale-horiz-incr"], mouthHeight: ["mouth/mouth-scale-vert-decr", "mouth/mouth-scale-vert-incr"], mouthDepth: ["mouth/mouth-scale-depth-decr", "mouth/mouth-scale-depth-incr"],
  mouthUp: ["mouth/mouth-trans-down", "mouth/mouth-trans-up"], mouthOut: ["mouth/mouth-trans-backward", "mouth/mouth-trans-forward"], mouthCorners: ["mouth/mouth-angles-down", "mouth/mouth-angles-up"],
  upperLip: ["mouth/mouth-upperlip-volume-decr", "mouth/mouth-upperlip-volume-incr"], lowerLip: ["mouth/mouth-lowerlip-volume-decr", "mouth/mouth-lowerlip-volume-incr"], upperLipHeight: ["mouth/mouth-upperlip-height-decr", "mouth/mouth-upperlip-height-incr"],
  lowerLipHeight: ["mouth/mouth-lowerlip-height-decr", "mouth/mouth-lowerlip-height-incr"], upperLipWidth: ["mouth/mouth-upperlip-width-decr", "mouth/mouth-upperlip-width-incr"], lowerLipWidth: ["mouth/mouth-lowerlip-width-decr", "mouth/mouth-lowerlip-width-incr"],
  cupidsBow: ["mouth/mouth-cupidsbow-decr", "mouth/mouth-cupidsbow-incr"], cupidsBowWidth: ["mouth/mouth-cupidsbow-width-decr", "mouth/mouth-cupidsbow-width-incr"], philtrum: ["mouth/mouth-philtrum-volume-decr", "mouth/mouth-philtrum-volume-incr"],
  laughLines: ["mouth/mouth-laugh-lines-out", "mouth/mouth-laugh-lines-in"], dimples: ["mouth/mouth-dimples-out", "mouth/mouth-dimples-in"],
  chinWidth: ["chin/chin-width-decr", "chin/chin-width-incr"], chinHeight: ["chin/chin-height-decr", "chin/chin-height-incr"], chinOut: ["chin/chin-prominent-decr", "chin/chin-prominent-incr"], chinBones: ["chin/chin-bones-decr", "chin/chin-bones-incr"],
  chinCleft: ["chin/chin-cleft-decr", "chin/chin-cleft-incr"], chinPointed: ["", "chin/chin-triangle"], jawOut: ["chin/chin-prognathism-decr", "chin/chin-prognathism-incr"], jawDrop: ["chin/chin-jaw-drop-decr", "chin/chin-jaw-drop-incr"],
  earSize: ["ears/*-ear-scale-decr", "ears/*-ear-scale-incr"], earsOut: ["ears/*-ear-wing-decr", "ears/*-ear-wing-incr"], earLobes: ["ears/*-ear-lobe-decr", "ears/*-ear-lobe-incr"], earsPointed: ["", "ears/*-ear-shape-pointed"],
  earsUp: ["ears/*-ear-trans-down", "ears/*-ear-trans-up"], earsTurn: ["ears/*-ear-rot-backward", "ears/*-ear-rot-forward"],
};
const BUILD: { [word in BuildFeature]: [string, string] } = {
  neckWidth: ["neck/neck-scale-horiz-decr", "neck/neck-scale-horiz-incr"], neckDepth: ["neck/neck-scale-depth-decr", "neck/neck-scale-depth-incr"], neckLength: ["neck/neck-scale-vert-decr", "neck/neck-scale-vert-incr"], doubleChin: ["neck/neck-double-decr", "neck/neck-double-incr"],
  shoulders: ["torso/torso-vshape-decr", "torso/torso-vshape-incr"], chestWidth: ["torso/torso-scale-horiz-decr", "torso/torso-scale-horiz-incr"], chestDepth: ["torso/torso-scale-depth-decr", "torso/torso-scale-depth-incr"], torsoLength: ["torso/torso-scale-vert-decr", "torso/torso-scale-vert-incr"],
  chestMuscle: ["torso/torso-muscle-pectoral-decr", "torso/torso-muscle-pectoral-incr"], backMuscle: ["torso/torso-muscle-dorsi-decr", "torso/torso-muscle-dorsi-incr"], bust: ["breast/female-young-averagemuscle-averageweight-mincup-averagefirmness", "breast/female-young-averagemuscle-averageweight-maxcup-averagefirmness"],
  waistUp: ["hip/hip-waist-down", "hip/hip-waist-up"], hipWidth: ["hip/hip-scale-horiz-decr", "hip/hip-scale-horiz-incr"], hipDepth: ["hip/hip-scale-depth-decr", "hip/hip-scale-depth-incr"], belly: ["stomach/stomach-tone-incr", "stomach/stomach-tone-decr"], bottom: ["buttocks/buttocks-volume-decr", "buttocks/buttocks-volume-incr"],
  upperArmLength: ["armslegs/*-upperarm-scale-vert-decr", "armslegs/*-upperarm-scale-vert-incr"], lowerArmLength: ["armslegs/*-lowerarm-scale-vert-decr", "armslegs/*-lowerarm-scale-vert-incr"],
  upperArmFat: ["armslegs/*-upperarm-fat-decr", "armslegs/*-upperarm-fat-incr"], lowerArmFat: ["armslegs/*-lowerarm-fat-decr", "armslegs/*-lowerarm-fat-incr"], upperArmMuscle: ["armslegs/*-upperarm-muscle-decr", "armslegs/*-upperarm-muscle-incr"], lowerArmMuscle: ["armslegs/*-lowerarm-muscle-decr", "armslegs/*-lowerarm-muscle-incr"],
  upperLegLength: ["armslegs/upperlegs-height-decr", "armslegs/upperlegs-height-incr"], lowerLegLength: ["armslegs/lowerlegs-height-decr", "armslegs/lowerlegs-height-incr"],
  upperLegFat: ["armslegs/*-upperleg-fat-decr", "armslegs/*-upperleg-fat-incr"], lowerLegFat: ["armslegs/*-lowerleg-fat-decr", "armslegs/*-lowerleg-fat-incr"], upperLegMuscle: ["armslegs/*-upperleg-muscle-decr", "armslegs/*-upperleg-muscle-incr"], lowerLegMuscle: ["armslegs/*-lowerleg-muscle-decr", "armslegs/*-lowerleg-muscle-incr"],
  handSize: ["armslegs/*-hand-scale-decr", "armslegs/*-hand-scale-incr"], fingerLength: ["armslegs/*-hand-fingers-length-decr", "armslegs/*-hand-fingers-length-incr"], fingerThick: ["armslegs/*-hand-fingers-diameter-decr", "armslegs/*-hand-fingers-diameter-incr"],
  footSize: ["armslegs/*-foot-scale-decr", "armslegs/*-foot-scale-incr"], footWidth: ["armslegs/*-foot-scale-horiz-decr", "armslegs/*-foot-scale-horiz-incr"],
};
const MOODS: { [word in Movement]: string[] } = {
  blink: ["eye-left-closure", "eye-right-closure"], blinkLeft: ["eye-left-closure"], blinkRight: ["eye-right-closure"], squint: ["eye-left-slit", "eye-right-slit"], wide: ["eye-left-opened-up", "eye-right-opened-up"],
  browsUp: ["eyebrows-left-up", "eyebrows-right-up"], browsDown: ["eyebrows-left-down", "eyebrows-right-down"], browsInnerUp: ["eyebrows-left-inner-up", "eyebrows-right-inner-up"], browsOuterUp: ["eyebrows-left-extern-up", "eyebrows-right-extern-up"],
  smile: ["mouth-corner-puller"], frown: ["mouth-depression"], open: ["mouth-open"], part: ["mouth-parling"], kiss: ["mouth-pursing"], press: ["mouth-compression"], stretch: ["mouth-retraction"], sneer: ["nose-left-elevation", "nose-right-elevation"], flare: ["nose-left-dilatation", "nose-right-dilatation"],
  lipsForward: ["mouth-protusion"], pout: ["mouth-eversion"], upperLipUp: ["mouth-elevation"], lowerLipDown: ["mouth-depression-retraction"], grin: ["mouth-upward-retraction"], bare: ["mouth-part-later"],
};

const text = (file: string) => fs.readFileSync(path.join(data, file), "utf8");
const co: P[] = [];
const groups = new Map<string, number[][]>();
{
  let group = "";
  for (const line of text("3dobjs/base.obj").split("\n")) {
    const [what, ...rest] = line.trim().split(/\s+/);
    if (what === "v") co.push(rest.map(Number) as P);
    else if (what === "g") group = rest[0]!;
    else if (what === "f") groups.set(group, [...(groups.get(group) ?? []), rest.map((x) => +x.split("/")[0]! - 1)]);
  }
}
/** The parts that are kept, and the groups of the base that each is made of. */
const PARTS: [string, string[]][] = [
  ["skin", ["body"]], ["suit", ["helper-tights"]], ["skirt", ["helper-skirt"]], ["eyes", ["helper-l-eye", "helper-r-eye"]], ["teeth", ["helper-upper-teeth", "helper-lower-teeth"]], ["tongue", ["helper-tongue"]],
  ["lashes", ["helper-l-eyelashes-1", "helper-l-eyelashes-2", "helper-r-eyelashes-1", "helper-r-eyelashes-2"]],
];
/** Where each point of the base went. */
const went = new Map<number, number>();
const parts = PARTS.map(([name, of]) => {
  const faces = of.flatMap((g) => groups.get(g)!);
  const from = went.size;
  for (const p of [...new Set(faces.flat())].sort((a, b) => a - b)) went.set(p, went.size);
  return { name, from, points: went.size - from, faces: faces.map((f) => f.map((p) => went.get(p)!)) };
});

/** The bones that are kept, the joints they begin at, and the bones of the rig whose weights they get. `Left` stands for both sides. */
interface Rig { bones: { [bone: string]: { head: string; tail: string } }; joints: { [name: string]: number[] } }
const rig = JSON.parse(text("rigs/default.mhskel")) as Rig;
const weights = (JSON.parse(text("rigs/default_weights.mhw")) as { weights: { [bone: string]: [number, number][] } }).weights;
const finger = (name: string, k: number): [string, string[]][] => [1, 2, 3].map((j) => [`Left${name}${j}`, [`finger${k}-${j}.L`]]);
const KEPT: [string, string[]][] = [
  ["Hips", ["root", "pelvis.L", "pelvis.R", "spine05"]], ["Spine", ["spine04", "spine03"]], ["Chest", ["spine02", "spine01", "breast.L", "breast.R"]], ["Neck", ["neck01", "neck02", "neck03"]], ["Head", ["head"]],
  ["LeftShoulder", ["clavicle.L", "shoulder01.L"]], ["LeftUpperArm", ["upperarm01.L", "upperarm02.L"]], ["LeftLowerArm", ["lowerarm01.L"]], ["LeftWrist", ["lowerarm02.L"]], ["LeftHand", ["wrist.L", "metacarpal1.L", "metacarpal2.L", "metacarpal3.L", "metacarpal4.L"]],
  ...finger("Thumb", 1), ...finger("Index", 2), ...finger("Middle", 3), ...finger("Ring", 4), ...finger("Little", 5),
  ["LeftUpperLeg", ["upperleg01.L", "upperleg02.L"]], ["LeftLowerLeg", ["lowerleg01.L", "lowerleg02.L"]], ["LeftFoot", ["foot.L"]], ["LeftToes", ["toe1-1.L"]],
];
const kept = KEPT.flatMap(([name, of]): [string, string[]][] => (name.startsWith("Left") ? [[name, of], [name.replace("Left", "Right"), of.map((b) => b.replace(/L$/, "R"))]] : [[name, of]]));
const others = (bone: string) => (/^toe/.test(bone) ? (bone.endsWith("L") ? "LeftToes" : "RightToes") : "Head");
const boneOf = new Map(Object.keys(weights).map((b) => [b, kept.findIndex(([name, of]) => of.includes(b) || (!kept.some(([, all]) => all.includes(b)) && name === others(b)))]));
/** Where the joints are, as groups of points whose middle it is. */
const joints: [string, number[]][] = kept.map(([name, [first]]) => [name, rig.joints[rig.bones[first === "root" ? "pelvis.L" : first!]!.head]!]);
for (const side of ["L", "R"]) {
  const s = side === "L" ? "Left" : "Right";
  for (const [k, f] of ["Thumb", "Index", "Middle", "Ring", "Little"].entries()) joints.push([`${s}${f}Tip`, rig.joints[rig.bones[`finger${k + 1}-3.${side}`]!.tail]!]);
  joints.push([`${s}ToesTip`, rig.joints[rig.bones[`toe2-3.${side}`]!.tail]!]);
  joints.push([`${s}Eye`, rig.joints[rig.bones[`eye.${side}`]!.head]!]);
}

/** A number of 7 bits a byte, with its sign in the lowest. */
const bytes: number[] = [];
const put = (x: number) => {
  let z = x < 0 ? -2 * x - 1 : 2 * x;
  for (; z > 127; z = Math.floor(z / 128)) bytes.push((z % 128) + 128);
  bytes.push(z);
};
/** Steps of a fifth of a millimetre. */
const STEP = 500;
const spots = [...went.keys()].map((p) => co[p]!);
const mean = (list: number[], of: (p: number) => P): P => [0, 1, 2].map((a) => list.reduce((s, p) => s + of(p)[a]!, 0) / list.length) as P;
spots.push(...joints.map(([, list]) => mean(list, (p) => co[p]!)));
for (let a = 0; a < 3; a++) spots.reduce((last, p) => (put(Math.round(p[a]! * 1000) - last), Math.round(p[a]! * 1000)), 0);
let last = 0;
for (const { faces } of parts) for (const f of faces) for (const p of f) put(p - last), (last = p);
{
  const all: Map<number, number>[] = [...went].map(() => new Map());
  for (const [bone, list] of Object.entries(weights)) for (const [p, w] of list) if (went.has(p)) all[went.get(p)!]!.set(boneOf.get(bone)!, (all[went.get(p)!]!.get(boneOf.get(bone)!) ?? 0) + w);
  for (const [p, had] of all.entries()) {
    const list = [...had].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 5);
    const sum = list.reduce((s, [, w]) => s + w, 0);
    if (!sum) throw new Error(`Nothing holds point ${p}.`);
    const parts = list.map(([b, w]) => [b, Math.round((w / sum) * 250)] as const).filter(([, w]) => w);
    put(parts.length);
    for (const [b, w] of parts) put(b), put(w);
  }
}
const shapes: { [name: string]: [at: number, points: number] } = {};
const target = (name: string, files: string[]) => {
  const moved = new Map<number, P>();
  for (const file of files)
    for (const line of text(`targets/${file}.target`).split("\n")) {
      if (!line.trim() || line.startsWith("#")) continue;
      const [p, x, y, z] = line.trim().split(/\s+/).map(Number) as [number, number, number, number];
      const had = moved.get(p) ?? [0, 0, 0];
      moved.set(p, [had[0] + x, had[1] + y, had[2] + z]);
    }
  const rows: [number, P][] = [...moved].filter(([p]) => went.has(p)).map(([p, d]) => [went.get(p)!, d]);
  for (const [k, [, list]] of joints.entries()) rows.push([went.size + k, mean(list, (p) => moved.get(p) ?? [0, 0, 0])]);
  const whole = rows.map(([p, d]) => [p, d.map((x) => Math.round(x * STEP)) as P] as const).filter(([, d]) => d.some((x) => x)).sort((a, b) => a[0] - b[0]);
  shapes[name] = [bytes.length, whole.length];
  let before = -1;
  for (const [p] of whole) put(p - before - 1), (before = p);
  for (let a = 0; a < 3; a++) whole.reduce((l, [, d]) => (put(d[a]! - l), d[a]!), 0);
};
const both = (file: string) => (file.includes("*") ? [file.replace("*", "l"), file.replace("*", "r")] : [file]);
for (const [words, kind] of [[FACE, "face"], [BUILD, "build"]] as const)
  for (const [word, [less, more]] of Object.entries(words)) {
    if (less) target(`${kind}/${word}-`, both(less));
    target(`${kind}/${word}+`, both(more));
  }
for (const [word, files] of Object.entries(MOODS)) target(`mood/${word}`, files.map((f) => `expression/units/caucasian/${f}`));
for (const sex of ["female", "male"])
  for (const age of ["young", "old"]) {
    for (const [from, name] of [["africa", "african"], ["asia", "asian"], ["europe", "caucasian"]]) target(`${sex}/${age}/${from}`, [`macrodetails/${name}-${sex}-${age}`]);
    for (const muscle of ["min", "average", "max"]) for (const weight of ["min", "average", "max"]) target(`${sex}/${age}/${muscle}/${weight}`, [`macrodetails/universal-${sex}-${age}-${muscle}muscle-${weight}weight`]);
    for (const [name, file] of [["ideal", "ideal"], ["odd", "uncommon"]]) target(`${sex}/${age}/${name}`, [`macrodetails/proportions/${sex}-${age}-averagemuscle-averageweight-${file}proportions`]);
    if (age === "young") for (const h of ["min", "max"]) target(`${sex}/${h}height`, [`macrodetails/height/${sex}-young-averagemuscle-averageweight-${h}height`]);
  }

/** Lines on the left half of the face, from its middle or from the inner corner of the eye outward, by the numbers of their points in the base. */
const LINES: { [name: string]: number[] } = {
  brow: [6984, 6956, 6953, 6952, 6954, 6955, 6966],
  mouth: [493, 7242, 7236, 7230, 7197, 7203, 10374, 7186, 7182],
  upperLip: [466, 7222, 7219, 7216, 7211, 11956, 7170, 7171, 7168, 7167, 7182],
  lowerLip: [496, 7245, 7239, 7233, 7200, 7201, 10371, 7183, 7182],
  noseWing: [6973, 7052, 7051, 7053, 11673, 11669, 7057, 7119],
  nostril: [7092, 7093, 7094, 7096, 7082, 7087],
  underNose: [317, 7079, 7078, 7073, 7076, 7054, 7095, 7119],
};
{
  // Around the eye lie rings of points. Each falls into an upper and a lower half between its corners.
  const beside = new Map<number, Set<number>>();
  for (const f of groups.get("body")!) f.forEach((a, k) => [f[(k + 1) % 4]!, f[(k + 3) % 4]!].forEach((b) => (beside.get(a) ?? beside.set(a, new Set()).get(a)!).add(b)));
  for (const [first, last, more, names] of [[11465, 11490, [11742, 11743], ["upperLid", "lowerLid"]], [11491, 11516, [11744, 11745], ["lidFold", "underEye"]]] as const) {
    const ring = [first as number];
    for (;;) {
      const next = [...beside.get(ring.at(-1)!)!].find((b) => ((b >= first && b <= last) || (more as readonly number[]).includes(b)) && !ring.includes(b));
      if (next === undefined) break;
      ring.push(next);
    }
    if (ring.length !== last - first + 3) throw new Error(`The ring from ${first} has ${ring.length} points.`);
    const x = (p: number) => co[p]![0];
    const inner = ring.reduce((a, b) => (x(b) < x(a) ? b : a)), outer = ring.reduce((a, b) => (x(b) > x(a) ? b : a));
    const turned = [...ring.slice(ring.indexOf(inner)), ...ring.slice(0, ring.indexOf(inner))];
    const [one, two] = [turned.slice(0, turned.indexOf(outer) + 1), [inner, ...turned.slice(turned.indexOf(outer)).reverse()]];
    const height = (l: number[]) => l.reduce((s, p) => s + co[p]![1], 0) / l.length;
    [LINES[names[0]], LINES[names[1]]] = height(one) > height(two) ? [one, two] : [two, one];
  }
}
const spotOf = (p: readonly number[]) => p.map((x) => Math.round(x * 200)).join();
const bySpot = new Map(co.slice(0, 13380).map((p, i) => [spotOf(p), i]));
const mirrored = (p: number) => bySpot.get(spotOf([-co[p]![0], co[p]![1], co[p]![2]]))!;
const lines = Object.fromEntries(Object.entries(LINES).map(([name, list]) => [name, [list, list.map(mirrored)].map((l) => l.map((p) => went.get(p)!))]));

const head = Buffer.from(JSON.stringify({ lines, step: STEP, parts: parts.map(({ name, points, faces }) => [name, points, faces.length]), bones: kept.map(([name]) => name), joints: joints.map(([name]) => name), shapes }));
const size = Buffer.alloc(4);
size.writeUInt32LE(head.length);
const whole = Buffer.concat([size, head, Uint8Array.from(bytes)]);
const packed = zlib.brotliCompressSync(whole, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_LGWIN]: 24, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: whole.length } });
fs.writeFileSync(out, packed);
console.log(`${out}: ${went.size} points, ${Object.keys(shapes).length} shapes, ${(whole.length / 1e6).toFixed(1)} MB packed in ${(packed.length / 1e6).toFixed(2)} MB`);
