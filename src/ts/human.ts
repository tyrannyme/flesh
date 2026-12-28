import fs from "node:fs";
import zlib from "node:zlib";
import { eye, type Eye } from "./eye.ts";
import { maths } from "./kernel.ts";
import type { Bone } from "./motion.ts";
import { person, type Body } from "./person.ts";
import { back, NOWHERE, times, type Matrix } from "./rig.ts";
import { gripped, join, mesh, Shape, type Point } from "./shape.ts";
import { after, cross, dot, frame, length, plus, spun, STILL, turned, undo, unit, type Turn } from "./spin.ts";

const [sin, cos, asin, atan2] = [maths("sin"), maths("cos"), maths("asin"), maths("atan2")];
const RAD = Math.PI / 180;

// A grown person to start from: one skin whose points are blended from shapes that people modelled, with its joints and with how much each bone
// holds each point. All of that is data of the MakeHuman project, released as CC0 (src/human/README.md). tools/human.ts packed it.

/** What a face can be, each from -1 to 1, and 0 as it comes. */
export type FaceFeature = "headWidth" | "headHeight" | "headDepth" | "headBack" | "headFat" | "headOval" | "headRound" | "headSquare" | "headLong" | "headHeart" | "headDiamond" | "headTriangle" | "foreheadHeight" | "foreheadOut" | "foreheadRound" | "temples" | "browUp" | "browOut" | "browAngle" | "eyeSize" | "eyeUp" | "eyesApart" | "eyeOpen" | "eyeOpenInner" | "eyeOpenOuter" | "eyeInnerUp" | "eyeOuterUp" | "eyeInnerWide" | "eyeOuterWide" | "eyeFoldUp" | "eyeFoldRound" | "eyeFoldAngle" | "epicanthus" | "eyeBags" | "cheekbones" | "cheeks" | "cheeksUp" | "cheeksInner" | "noseWidth" | "noseHeight" | "noseDepth" | "noseUp" | "noseOut" | "noseBridge" | "noseMiddle" | "noseWings" | "nostrils" | "nostrilsUp" | "noseFlare" | "noseTipUp" | "noseTipWidth" | "noseBaseUp" | "noseHump" | "noseCurve" | "noseGreek" | "noseFull" | "mouthWidth" | "mouthHeight" | "mouthDepth" | "mouthUp" | "mouthOut" | "mouthCorners" | "upperLip" | "lowerLip" | "upperLipHeight" | "lowerLipHeight" | "upperLipWidth" | "lowerLipWidth" | "cupidsBow" | "cupidsBowWidth" | "philtrum" | "laughLines" | "dimples" | "chinWidth" | "chinHeight" | "chinOut" | "chinBones" | "chinCleft" | "chinPointed" | "jawOut" | "jawDrop" | "earSize" | "earsOut" | "earLobes" | "earsPointed" | "earsUp" | "earsTurn";
/** What a body can be, each from -1 to 1. */
export type BuildFeature = "neckWidth" | "neckDepth" | "neckLength" | "doubleChin" | "shoulders" | "chestWidth" | "chestDepth" | "torsoLength" | "chestMuscle" | "backMuscle" | "bust" | "waistUp" | "hipWidth" | "hipDepth" | "belly" | "bottom" | "upperArmLength" | "lowerArmLength" | "upperArmFat" | "lowerArmFat" | "upperArmMuscle" | "lowerArmMuscle" | "upperLegLength" | "lowerLegLength" | "upperLegFat" | "lowerLegFat" | "upperLegMuscle" | "lowerLegMuscle" | "handSize" | "fingerLength" | "fingerThick" | "footSize" | "footWidth";
/** One thing that a face does, from 0 to 1. `bare` shows the teeth. */
export type Movement = "blink" | "blinkLeft" | "blinkRight" | "squint" | "wide" | "browsUp" | "browsDown" | "browsInnerUp" | "browsOuterUp" | "smile" | "frown" | "open" | "part" | "kiss" | "press" | "stretch" | "sneer" | "flare" | "lipsForward" | "pout" | "upperLipUp" | "lowerLipDown" | "grin" | "bare";
/** A whole face that feels, says a sound or looks somewhere. The names are those of the VRM standard, and `laugh`, `smirk`, `worried`, `annoyed`, `thinking`,
 * `mbp` and `fv` stand beside them. */
export type Expression = "happy" | "angry" | "sad" | "relaxed" | "surprised" | "laugh" | "smirk" | "worried" | "annoyed" | "thinking" | "aa" | "ih" | "ou" | "ee" | "oh" | "mbp" | "fv" | "lookUp" | "lookDown" | "lookLeft" | "lookRight";
export type Mood = Movement | Expression;
/** How much of each movement a face makes, of the whole face or of one half: `{ smile: 0.8, "browsUp.left": 0.5 }`. */
export type Recipe = { [movement in Movement | `${Movement}.left` | `${Movement}.right`]?: number };
/** What each is made of. A feeling leaves the lips nearly closed, so that a sound can go on top of it, and a sound leaves the brows and the lids alone. Only
 * `laugh` opens the mouth. What ends in `.left` or `.right` is done by that half of the face. */
export const EXPRESSIONS: { [word in Expression]: Recipe } = {
  happy: { smile: 0.85, squint: 0.4, browsOuterUp: 0.4 },
  laugh: { grin: 1, upperLipUp: 0.15, open: 0.35, squint: 0.6, browsUp: 0.5 },
  smirk: { "smile.left": 1, "squint.right": 0.4, "browsUp.left": 0.9, "browsDown.right": 0.3 },
  relaxed: { smile: 0.35, blink: 0.22, browsUp: 0.3 },
  surprised: { browsUp: 1.5, wide: 1.2, open: 0.07 },
  worried: { browsInnerUp: 1.4, wide: 0.3, frown: 0.4, stretch: 0.4 },
  sad: { browsInnerUp: 1.2, blink: 0.25, frown: 0.8, pout: 0.4 },
  annoyed: { browsDown: 0.9, squint: 0.7, "press.left": 0.7, "frown.right": 0.5 },
  angry: { browsDown: 1.6, sneer: 1, wide: 0.4, squint: 0.3, press: 0.3, frown: 0.6 },
  thinking: { "browsUp.left": 1.2, "browsDown.right": 0.8, "squint.right": 0.5, "press.right": 0.8, kiss: 0.35 },
  aa: { open: 0.5, upperLipUp: 0.15 },
  // As the game formats have them, which took them from Japanese: "ih" as in see, "ee" as in bed.
  ih: { grin: 0.45, stretch: 0.5, lowerLipDown: 0.2 },
  ee: { open: 0.24, stretch: 0.55, lowerLipDown: 0.3, upperLipUp: 0.2 },
  oh: { open: 0.3, lipsForward: 0.4, kiss: 0.5 },
  ou: { kiss: 1, lipsForward: 0.15 },
  mbp: { press: 0.5, kiss: 0.2 },
  fv: { upperLipUp: 0.7, pout: -1, press: 0.3, open: -0.14 },
  lookUp: { wide: 0.4 }, lookDown: { blink: 0.35 }, lookLeft: {}, lookRight: {},
};
/** `lidFold` is the crease above the upper lid, and `underEye` the one below the lower. */
export type FaceLine = "brow" | "upperLid" | "lowerLid" | "lidFold" | "underEye" | "noseWing" | "nostril" | "underNose";
/** From the right corner to the left: where the lips meet, and the upper and the lower edge of their red. */
export type MouthLine = "mouth" | "upperLip" | "lowerLip";
/** What the fingers do. As the body comes they are relaxed. */
export type Fingers = "relaxed" | "open" | "fist" | "point" | { hold: number };
type Side = "Left" | "Right";

export interface HumanOptions {
  /** In metres, from the ground to the top of the head. */
  tall?: number;
  /** 0 is a woman and 1 a man, and what lies between is between. */
  sex?: "woman" | "man" | number;
  /** In years, 18 to 90. */
  age?: number;
  /** 0 is none, 0.5 as most have, 1 an athlete's. */
  muscle?: number;
  /** 0 is thin, 0.5 as most are, 1 heavy. */
  weight?: number;
  /** 0 is as people are, and 1 as fashion draws them: longer legs, a smaller head. */
  ideal?: number;
  /** Where the family comes from, as shares: `{ asia: 1 }`, `{ africa: 0.5, europe: 0.5 }`. An even share of each if left out. */
  from?: { africa?: number; asia?: number; europe?: number };
  face?: { [word in FaceFeature]?: number };
  build?: { [word in BuildFeature]?: number };
  /** What the face does all the time: `{ smile: 0.3, browsDown: 0.4 }`. */
  mood?: { [word in Mood]?: number };
  /** What a clip or a game can make the face do, as morphs: `["blink", "smile"]`, or `"all"` for every expression and the blinks. */
  morphs?: readonly (Mood | (string & {}))[] | "all";
  /** Expressions of its own, or its own way of one that is there: `{ welcome: { smile: 0.9, "browsUp.left": 0.4 } }`. */
  expressions?: { [word: string]: Recipe };
  hands?: Fingers | { left?: Fingers; right?: Fingers };
  /** Bones for the fingers too, three each: `LeftThumb1` to `LeftLittle3`, resting as `hands` has them. Without it a hand is one piece. */
  fingers?: boolean;
}

export interface WearOptions {
  /** How far it stands off the body, in metres. */
  loose?: number | ((p: Point) => number);
  /** How thick its cloth is, which shows at its hems. */
  thick?: number;
  /** How often its bumps are evened out: a few times for a shirt, 20 for a stiff jacket that shows no muscle. */
  even?: number;
  /** `skirt` hangs from the waist around both legs. `straight` is for trousers: from the calf down they fall straight, over the shoe, and don't
   * follow the ankle and the foot. */
  cut?: "body" | "straight" | "skirt";
}

/** A grown person, standing with the arms straight out, as `person()` has its bones. */
export interface Human {
  /** As `person()` has them, and with `fingers` three for each finger. */
  bones: Body & { [finger in `${Side}${"Thumb" | "Index" | "Middle" | "Ring" | "Little"}${1 | 2 | 3}`]?: Bone };
  /** The whole skin, from the crown to the toes. */
  skin: Shape;
  /** The skin of these bones only, for what clothes leave bare: `bare("Head", "Neck", "LeftHand", "RightHand")`. */
  bare(...bones: string[]): Shape;
  /** The two eyes, that fit the lids. As `eye()` has it, without lids of its own. */
  eyes(look?: Omit<Eye, "lid" | "open" | "lean" | "apart">): Shape;
  /** Lashes along the four lids, as thin strips. */
  lashes: Shape;
  teeth: Shape;
  tongue: Shape;
  /** Where a face is drawn: lines on this very skin, for ink and paint. Of a pair, the left one goes from the nose outward, and so does the right one. */
  lines: { [line in FaceLine]: { left: Point[]; right: Point[] } } & { [line in MouthLine]: Point[] };
  /** Whether a place on the skin is within the red of the lips, for `skin.paint((p) => (him.lips(p) ? "#b5534f" : undefined), 1024)`. */
  lips(p: Point): boolean;
  /** Whether a place on the skin is inside the mouth, to paint it dark. */
  inMouth(p: Point): boolean;
  /** Cloth that lies around the body wherever `where` says so, hemmed where it ends, and bends with it:
   * `wear(([x, y]) => y > 1 && Math.abs(x) < 0.6, { loose: 0.012 })` is a shirt with half sleeves. It covers all but the head and the hands. */
  wear(where: (p: Point) => boolean, options?: WearOptions): Shape;
}

interface Data {
  lines: { [name: string]: [left: number[], right: number[]] };
  parts: { name: string; from: number; points: number; faces: Int32Array }[];
  bones: string[]; joints: string[]; shapes: string[]; count: number;
  /** All points and then all joints, in tenths of a metre. */
  co: Float64Array;
  /** Up to five bones for each point, with shares that sum to 1. */
  holds: { bone: number; share: number }[][];
  /** Adds a shape to some points, `much` of it. */
  add(shape: string, much: number, to: Float64Array): void;
}
let known: Data | undefined;
function data(): Data {
  if (known) return known;
  const all = zlib.brotliDecompressSync(fs.readFileSync(new URL("../human/human.bin", import.meta.url)));
  const size = all.readUInt32LE(0);
  const head = JSON.parse(all.toString("utf8", 4, 4 + size)) as { lines: Data["lines"]; step: number; parts: [string, number, number][]; bones: string[]; joints: string[]; shapes: { [name: string]: [number, number] } };
  const start = 4 + size;
  let at = start;
  const take = () => {
    let [z, much] = [0, 1];
    for (;;) {
      const b = all[at++]!;
      z += (b & 127) * much;
      if (b < 128) return z % 2 ? -(z + 1) / 2 : z / 2;
      much *= 128;
    }
  };
  const count = head.parts.reduce((n, [, points]) => n + points, 0);
  const n = count + head.joints.length;
  const co = new Float64Array(n * 3);
  for (let a = 0; a < 3; a++) for (let p = 0, x = 0; p < n; p++) co[p * 3 + a] = (x += take()) / 1000;
  let [from, last] = [0, 0];
  const parts = head.parts.map(([name, points, faces]) => {
    const list = new Int32Array(faces * 4);
    for (let k = 0; k < list.length; k++) list[k] = (last += take()) - from;
    from += points;
    return { name, from: from - points, points, faces: list };
  });
  const holds = Array.from({ length: count }, () => {
    const list = Array.from({ length: take() }, () => ({ bone: take(), share: take() }));
    const sum = list.reduce((s, h) => s + h.share, 0);
    return list.map(({ bone, share }) => ({ bone, share: share / sum }));
  });
  return (known = { lines: head.lines, parts, bones: head.bones, joints: head.joints, shapes: Object.keys(head.shapes), count, co, holds, add(shape, much, to) {
    if (!much) return;
    const found = head.shapes[shape];
    if (!found) throw new Error(`human: the base has no shape "${shape}".`);
    at = start + found[0];
    const points = new Int32Array(found[1]);
    for (let k = 0, p = -1; k < points.length; k++) points[k] = p += take() + 1;
    for (let a = 0; a < 3; a++) for (let k = 0, x = 0; k < points.length; k++) to[points[k]! * 3 + a]! += ((x += take()) / head.step) * much;
  } });
}

const some = (x: number) => +x.toFixed(3);
const list = (words: readonly string[]) => (words.length > 24 ? `${words.slice(0, 24).join(", ")} and ${words.length - 24} more, which the guide lists` : words.join(", "));

/** Turns around a place, as three rows of four. */
function about(turn: Turn, from: Point, to: Point): Matrix {
  const [x, y, z] = [spun(turn, [1, 0, 0]), spun(turn, [0, 1, 0]), spun(turn, [0, 0, 1])];
  return [0, 1, 2].flatMap((r) => [x[r]!, y[r]!, z[r]!, to[r]! - (x[r]! * from[0] + y[r]! * from[1] + z[r]! * from[2])]);
}
const onto = (m: Matrix, [x, y, z]: Point): Point => [m[0]! * x + m[1]! * y + m[2]! * z + m[3]!, m[4]! * x + m[5]! * y + m[6]! * z + m[7]!, m[8]! * x + m[9]! * y + m[10]! * z + m[11]!];

/**
 * A grown person with a face, hands and feet, to dress and to colour: `human({ tall: 1.72, sex: "woman", face: { cheekbones: 0.4 } })`. It stands with its
 * arms straight out, palms down, looking to +Z, and `bones` are those of `person()`, so the clips of one figure play on every other.
 */
export function human(options: HumanOptions = {}): Human {
  const { tall = 1.72, sex: said = 0.5, age = 27, muscle = 0.5, weight = 0.5, ideal = 0, from = {}, face = {}, build = {}, mood = {}, morphs: asked = [], expressions = {}, hands = "relaxed", fingers = false } = options;
  const recipes: { [word: string]: Recipe } = { ...EXPRESSIONS, ...expressions };
  const morphs: readonly string[] = asked === "all" ? ["blink", "blinkLeft", "blinkRight", ...Object.keys(recipes)] : asked;
  const words = ["tall", "sex", "age", "muscle", "weight", "ideal", "from", "face", "build", "mood", "morphs", "expressions", "hands", "fingers"];
  const odd = Object.keys(options).find((k) => !words.includes(k));
  if (odd) throw new Error(`human: there is no "${odd}". It has ${words.join(", ")}.`);
  const share = (what: string, x: unknown, low: number, high: number): number => {
    if (!(typeof x === "number" && x >= low && x <= high)) throw new Error(`human: ${what} is ${JSON.stringify(x)}. It must be from ${low} to ${high}.`);
    return x;
  };
  const sex = said === "woman" ? 0 : said === "man" ? 1 : typeof said === "string" ? share('sex, unless it is "woman" or "man",', said, 0, 1) : share("sex", said, 0, 1);
  share("tall", tall, 1.2, 2.4), share("age", age, 18, 90), share("muscle", muscle, 0, 1), share("weight", weight, 0, 1), share("ideal", ideal, -1, 1);
  const places = ["africa", "asia", "europe"] as const;
  for (const k of Object.keys(from)) if (!places.includes(k as "asia")) throw new Error(`human: from has ${places.join(", ")}, and no "${k}".`);
  const shares = places.map((k) => share(`from.${k}`, from[k] ?? 0, 0, 1e6));
  const total = shares.reduce((a, b) => a + b);
  const base = data();
  const wordsOf = (kind: string) => [...new Set(base.shapes.filter((s) => s.startsWith(kind)).map((s) => s.slice(kind.length).replace(/[-+]$/, "")))];
  const [faces, builds, moods] = [wordsOf("face/"), wordsOf("build/"), [...wordsOf("mood/"), ...Object.keys(recipes)]];
  // The base leaves the tongue where it lies when the jaw drops. It goes with the lower teeth, most at its tip.
  const [teeth, tongue] = ["teeth", "tongue"].map((n) => base.parts.find((p) => p.name === n)!) as [Data["parts"][0], Data["parts"][0]];
  const jaw = new Float64Array(base.co.length);
  base.add("mood/open", 1, jaw);
  const lower = Array.from({ length: teeth.points }, (_, k) => teeth.from + k).filter((p) => jaw[p * 3 + 1]! < -0.05);
  const deep = Array.from({ length: tongue.points }, (_, k) => base.co[(tongue.from + k) * 3 + 2]!);
  const [root, tip] = [Math.min(...deep), Math.max(...deep)];
  // A morph goes straight, and a lid goes around the eye. So that it clears the eye halfway, it ends as much further out as its straight way cuts off.
  const [ball, lash] = ["eyes", "lashes"].map((n) => base.parts.find((p) => p.name === n)!) as [Data["parts"][0], Data["parts"][0]];
  const spotOf = (p: number, from: ArrayLike<number>): Point => [from[p * 3]!, from[p * 3 + 1]!, from[p * 3 + 2]!];
  const lids = ([1, -1] as const).flatMap((s) => {
    const own = Array.from({ length: ball.points }, (_, k) => spotOf(ball.from + k, base.co)).filter((p) => p[0] * s > 0);
    const [low, high] = [Math.min, Math.max].map((f) => [0, 1, 2].map((a) => f(...own.map((p) => p[a]!)))) as [number[], number[]];
    const middle = low.map((v, a) => (v + high[a]!) / 2) as unknown as Point;
    const near = (high[0]! - low[0]!) * 0.5 * 1.6;
    return [...Array(base.parts[0]!.points).keys(), ...Array.from({ length: lash.points }, (_, k) => lash.from + k)].filter((p) => length(plus(spotOf(p, base.co), middle, -1)) < near).map((p) => ({ p, middle }));
  });
  /** Adds what a face does, `much` of it. */
  const does = (word: string, much: number, to: Float64Array): void => {
    const own = new Float64Array(to.length);
    doing(word, 1, own);
    const way = [0, 1, 2].map((a) => lower.reduce((sum, p) => sum + own[p * 3 + a]!, 0) / lower.length);
    deep.forEach((z, k) => way.forEach((d, a) => (own[(tongue.from + k) * 3 + a] = d * (0.4 + (0.6 * (z - root)) / (tip - root)))));
    for (const { p, middle } of lids) {
      const [from, d] = [plus(spotOf(p, base.co), middle, -1), spotOf(p, own)];
      const half = plus(from, d, 0.5);
      const cut = Math.min(length(from), length(plus(from, d))) - length(half);
      if (cut > 0) unit(half).forEach((x, a) => (own[p * 3 + a]! += x * cut * 2));
    }
    for (let k = 0; k < to.length; k++) to[k]! += own[k]! * much;
  };
  const doing = (word: string, much: number, to: Float64Array): void => {
    const parts = recipes[word];
    if (!parts) return base.add(`mood/${word}`, much, to);
    for (const [part, own] of Object.entries(parts)) {
      const [movement, half] = part.split(".") as [string, string?];
      if (!base.shapes.includes(`mood/${movement}`) || !/^[^.]+(\.(left|right))?$/.test(part))
        throw new Error(`human: ${word} uses "${part}". Name a movement such as smile, smile.left or smile.right.`);
      if (!Number.isFinite(own)) throw new Error(`human: ${word} needs a number for ${part}. Try 0.5.`);
      if (!half) {
        base.add(`mood/${movement}`, much * own, to);
        continue;
      }
      // One half of it, that fades out over the middle of the face.
      const all = new Float64Array(to.length);
      base.add(`mood/${movement}`, much * own, all);
      for (let p = 0; p < all.length; p += 3) {
        const x = Math.min(Math.max((base.co[p]! * (half === "left" ? 1 : -1)) / 0.3 + 0.5, 0), 1);
        for (let a = 0; a < 3; a++) to[p + a]! += all[p + a]! * x * x * (3 - 2 * x);
      }
    }
  };

  // 1. The form: a blend of what people modelled, in the pose they modelled it in.
  const co = base.co.slice();
  const old = Math.min(Math.max((age - 25) / 65, 0), 1);
  const thirds = (x: number): [string, number][] => (x < 0.5 ? [["min", 1 - 2 * x], ["average", 2 * x]] : [["average", 2 - 2 * x], ["max", 2 * x - 1]]);
  for (const [s, much] of [["female", 1 - sex], ["male", sex]] as const)
    for (const [a, aged] of [["young", 1 - old], ["old", old]] as const) {
      const one = much * aged;
      places.forEach((k, i) => base.add(`${s}/${a}/${k}`, one * (total ? shares[i]! / total : 1 / 3), co));
      for (const [m, strong] of thirds(muscle)) for (const [w, heavy] of thirds(weight)) base.add(`${s}/${a}/${m}/${w}`, one * strong * heavy, co);
      base.add(`${s}/${a}/${ideal < 0 ? "odd" : "ideal"}`, one * Math.abs(ideal), co);
    }
  for (const [kind, given, known] of [["face", face, faces], ["build", build, builds]] as const)
    for (const [word, much] of Object.entries(given)) {
      if (!known.includes(word)) throw new Error(`human: ${kind} has no "${word}". It has ${list(known)}.`);
      share(`${kind}.${word}`, much, base.shapes.includes(`${kind}/${word}-`) ? -1 : 0, 1);
      base.add(`${kind}/${word}${much! < 0 ? "-" : "+"}`, Math.abs(much!), co);
    }
  for (const [word, much] of Object.entries(mood)) {
    if (!moods.includes(word)) throw new Error(`human: mood has no "${word}". It has ${moods.join(", ")}.`);
    does(word, share(`mood.${word}`, much, 0, 1), co);
  }
  // Who is tall has longer legs, and not a larger head. The two forms say how much, and what is left over makes all of him larger.
  const skin = base.parts[0]!;
  const high = (of: Float64Array) => {
    let [low, top] = [Infinity, -Infinity];
    for (let p = 0; p < skin.points; p++) (low = Math.min(low, of[p * 3 + 1]!)), (top = Math.max(top, of[p * 3 + 1]!));
    return [low, top] as const;
  };
  const [low0, top0] = high(co);
  const more = tall * 10 - (top0 - low0);
  const other = co.slice();
  for (const [s, much] of [["female", 1 - sex], ["male", sex]] as const) base.add(`${s}/${more < 0 ? "min" : "max"}height`, much, other);
  const [low1, top1] = high(other);
  const way = Math.min(Math.max(more / (top1 - low1 - (top0 - low0)), 0), 1);
  for (let k = 0; k < co.length; k++) co[k] = co[k]! + (other[k]! - co[k]!) * way;
  const [low, top] = high(co);
  const size = tall / (top - low);
  for (let k = 0; k < co.length; k++) co[k] = (co[k]! - (k % 3 === 1 ? low : 0)) * size;

  // 2. The pose of `person()`. Every point goes where the bones that hold it, moved back again, bring it to the place it had. So a body whose arms
  // hang down looks as it was modelled.
  const joint = (name: string): Point => {
    const k = (base.count + base.joints.indexOf(name)) * 3;
    return [co[k]!, co[k + 1]!, co[k + 2]!];
  };
  const moved = new Map<string, Matrix>();
  const spot = new Map<string, Point>();
  const pose = (bone: string, turn: Turn, at: Point, from = joint(bone)) => (moved.set(bone, about(turn, from, at)), spot.set(bone, at));
  for (const bone of base.bones) pose(bone, STILL, joint(bone));
  const grips = typeof hands === "string" || (hands && "hold" in hands) ? { left: hands as Fingers, right: hands as Fingers } : hands;
  /** Around the first two ways, and the third square to them. */
  const square = (x: Point, near: Point): Turn => {
    const y = unit(plus(near, x, -dot(near, x)));
    return frame(x, y, cross(x, y));
  };
  const turnOf = (a: [Point, Point], b: [Point, Point]): Turn => after(square(...b), undo(square(...a)));
  const ends = new Map<string, Point>();
  const held = new Map<Side, { at: Point; radius: number }>();
  for (const side of ["Left", "Right"] as Side[]) {
    const s = side === "Left" ? 1 : -1;
    const out: Point = [s, 0, 0];
    const [arm, elbow, twist, wrist] = [joint(`${side}UpperArm`), joint(`${side}LowerArm`), joint(`${side}Wrist`), joint(`${side}Hand`)];
    const [upper, fore] = [unit(plus(elbow, arm, -1)), unit(plus(wrist, elbow, -1))];
    // An elbow bends to the front when the palm looks down.
    const hinge = unit(cross(upper, fore));
    const hinged: Point = [0, -s, 0];
    const at1: Point = plus(arm, out, length(plus(elbow, arm, -1)));
    pose(`${side}UpperArm`, turnOf([upper, hinge], [out, hinged]), arm);
    const turn2 = turnOf([fore, hinge], [out, hinged]);
    pose(`${side}LowerArm`, turn2, at1);
    const at2 = plus(at1, out, length(plus(wrist, elbow, -1)));
    const middle = joint(`${side}Middle1`);
    const across = plus(joint(`${side}Index1`), joint(`${side}Little1`), -1);
    const straight = unit(plus(middle, wrist, -1));
    const palm = unit(s > 0 ? cross(straight, across) : cross(across, straight));
    const turn3 = turnOf([straight, palm], [out, [0, -1, 0]]);
    pose(`${side}Hand`, turn3, at2);
    // Half the twist of the forearm lies between the elbow and the wrist.
    const same = turn2.reduce((sum, v, k) => sum + v * turn3[k]!, 0) < 0 ? -1 : 1;
    const half = turn2.map((v, k) => v + turn3[k]! * same);
    const long = Math.sqrt(half.reduce((sum, v) => sum + v * v, 0));
    pose(`${side}Wrist`, half.map((v) => v / long) as unknown as Turn, plus(at1, out, length(plus(twist, elbow, -1))), twist);
    const own = grips?.[side === "Left" ? "left" : "right"] ?? "relaxed";
    if (typeof own === "string" ? !["relaxed", "open", "fist", "point"].includes(own) : !(typeof own.hold === "number" && own.hold > 0 && own.hold <= tall * 0.03))
      throw new Error(`human: hands are ${JSON.stringify(own)}. They are "relaxed", "open", "fist", "point", or { hold: 0.016 }, the radius of a handle, up to ${some(tall * 0.03)} m.`);
    if (typeof own === "object") {
      // The staff lies in the fold between the palm and the fingers.
      const [knuckle, next, index, little] = ["Middle1", "Middle2", "Index1", "Little1"].map((f) => onto(moved.get(`${side}Hand`)!, joint(side + f))) as [Point, Point, Point, Point];
      const x = knuckle[0] - (s * length(plus(next, knuckle, -1))) / 2;
      const hand = moved.get(`${side}Hand`)!;
      const palms = base.holds.slice(0, skin.points).flatMap((h, p) => (h.some((b) => base.bones[b.bone] === `${side}Hand` && b.share > 0.4) ? [onto(hand, [co[p * 3]!, co[p * 3 + 1]!, co[p * 3 + 2]!])] : []))
        .filter((p) => Math.abs(p[0] - x) < tall * 0.01 && p[2] < index[2] && p[2] > little[2]);
      const at: Point = [x, Math.min(...palms.map((p) => p[1])) - own.hold, (index[2] + little[2]) / 2];
      held.set(side, { at, radius: own.hold });
    }
    for (const finger of ["Thumb", "Index", "Middle", "Ring", "Little"]) {
      const chain = [1, 2, 3].map((k) => joint(`${side}${finger}${k}`)).concat([joint(`${side}${finger}Tip`)]).map((p) => onto(moved.get(`${side}Hand`)!, p));
      const bends = bent(own, finger, chain, s, tall, held.get(side)?.at);
      let place = chain[0]!;
      for (let k = 0; k < 3; k++) {
        const there = about(bends[k]!, chain[k]!, place);
        moved.set(`${side}${finger}${k + 1}`, times(there, moved.get(`${side}Hand`)!));
        place = onto(there, chain[k + 1]!);
      }
      ends.set(`${side}${finger}`, place);
    }
    // A leg goes straight down, and its foot stays as it stands.
    const [hip, knee, ankle] = [joint(`${side}UpperLeg`), joint(`${side}LowerLeg`), joint(`${side}Foot`)];
    const upright = (a: Point, b: Point): Turn => {
      const lean = unit([b[0] - a[0], b[1] - a[1], 0]);
      return turnOf([lean, [0, 0, 1]], [[0, -1, 0], [0, 0, 1]]);
    };
    const turnA = upright(hip, knee), turnB = upright(knee, ankle);
    pose(`${side}UpperLeg`, turnA, hip);
    const knee2 = onto(moved.get(`${side}UpperLeg`)!, knee);
    pose(`${side}LowerLeg`, turnB, knee2);
    const ankle2 = onto(moved.get(`${side}LowerLeg`)!, ankle);
    pose(`${side}Foot`, STILL, ankle2);
    moved.set(`${side}Toes`, moved.get(`${side}Foot`)!);
    spot.set(`${side}Toes`, onto(moved.get(`${side}Foot`)!, joint(`${side}Toes`)));
    ends.set(`${side}Toes`, onto(moved.get(`${side}Foot`)!, joint(`${side}ToesTip`)));
  }
  // Straight legs reach further down.
  const home = base.bones.map((b) => back(moved.get(b)!)!);
  const change: Matrix[] = base.holds.map((holds) => {
    if (holds.length === 1) return moved.get(base.bones[holds[0]!.bone]!)!;
    const sum = NOWHERE.map((_, k) => holds.reduce((s, { bone, share }) => s + home[bone]![k]! * share, 0));
    return back(sum) ?? moved.get(base.bones[holds[0]!.bone]!)!;
  });
  const points: Point[] = change.map((m, p) => onto(m, [co[p * 3]!, co[p * 3 + 1]!, co[p * 3 + 2]!]));
  let ground = Infinity;
  for (let p = 0; p < skin.points; p++) ground = Math.min(ground, points[p]![1]);
  // The height was that of the body as it was modelled, with the feet apart.
  const crown = Math.max(...points.slice(0, skin.points).map((p) => p[1]));
  const last = tall / (crown - ground);
  const set = ([x, y, z]: Point): Point => [x * last, (y - ground) * last, z * last];
  for (let p = 0; p < points.length; p++) points[p] = set(points[p]!);
  const placeOf = (bone: string) => set(spot.get(bone)!);
  const left = (bone: string) => {
    const [x, y, z] = placeOf(bone);
    return [Math.max(x, 1e-4), y, z] as Point;
  };
  const bones = person(tall, {
    ...Object.fromEntries(["Hips", "Spine", "Chest", "Neck", "Head"].map((b) => [b, [0, ...placeOf(b).slice(1)]])), HeadTop: [0, tall, placeOf("Head")[2]],
    ...Object.fromEntries(["Shoulder", "UpperArm", "LowerArm", "Hand", "UpperLeg", "LowerLeg", "Foot", "Toes"].map((b) => [`Left${b}`, left(`Left${b}`)])),
    LeftHandTip: ((): Point => {
      const [x, y, z] = placeOf("LeftHand");
      const chain = [1, 2, 3].map((k) => joint(`LeftMiddle${k}`)).concat([joint("LeftMiddleTip")]);
      const long = length(plus(chain[0]!, joint("LeftHand"), -1)) + [1, 2, 3].reduce((s, k) => s + length(plus(chain[k]!, chain[k - 1]!, -1)), 0);
      return [x + long * last, y, z];
    })(),
    LeftToesTip: set(ends.get("LeftToes")!),
  });

  if (fingers)
    for (const side of ["Left", "Right"] as Side[])
      for (const finger of ["Thumb", "Index", "Middle", "Ring", "Little"])
        for (const k of [1, 2, 3]) {
          const [from, to] = [set(onto(moved.get(`${side}${finger}${k}`)!, joint(`${side}${finger}${k}`))), set(k < 3 ? onto(moved.get(`${side}${finger}${k}`)!, joint(`${side}${finger}${k + 1}`)) : ends.get(`${side}${finger}`)!)];
          (bones as { [bone: string]: Bone })[`${side}${finger}${k}`] = { from, to, on: k > 1 ? `${side}${finger}${k - 1}` : `${side}Hand` };
        }

  // 3. What goes out of here: shapes whose points know the bones that hold them.
  const merged = base.bones.map((b) => (/Wrist$/.test(b) ? b.replace("Wrist", "LowerArm") : !fingers && /(Thumb|Index|Middle|Ring|Little)\d$/.test(b) ? b.replace(/(Thumb|Index|Middle|Ring|Little)\d$/, "Hand") : b));
  const pull = (p: number) => {
    const out: { [bone: string]: number } = {};
    for (const { bone, share } of base.holds[p]!) out[merged[bone]!] = (out[merged[bone]!] ?? 0) + share;
    return out;
  };
  const partOf = (name: string) => base.parts.find((p) => p.name === name)!;
  const made = (name: string, keep: (points: readonly number[]) => boolean = () => true): Shape => {
    const { from, faces } = partOf(name);
    const at = new Map<number, number>();
    const kept: number[][] = [];
    for (let f = 0; f < faces.length; f += 4) {
      const own = [faces[f]!, faces[f + 1]!, faces[f + 2]!, faces[f + 3]!];
      if (keep(own)) kept.push(own.map((p) => (at.has(p) || at.set(p, at.size), at.get(p)!)));
    }
    const used = [...at.keys()].map((p) => p + from);
    let k = 0;
    let shape = mesh(used.map((p) => points[p]!), kept).follow(() => pull(used[k++]!));
    for (const word of morphs) {
      const to = new Float64Array(base.co.length);
      does(word, 1, to);
      if (!used.some((p) => to[p * 3] || to[p * 3 + 1] || to[p * 3 + 2])) continue;
      let j = 0;
      shape = shape.morph(word, (at) => {
        const p = used[j++]!;
        const d: Point = [to[p * 3]! * size, to[p * 3 + 1]! * size, to[p * 3 + 2]! * size];
        const m = change[p]!;
        return plus(at, onto([m[0]!, m[1]!, m[2]!, 0, m[4]!, m[5]!, m[6]!, 0, m[8]!, m[9]!, m[10]!, 0], d), last);
      });
    }
    return shape.smooth(80);
  };
  for (const word of morphs) if (!moods.includes(word)) throw new Error(`human: morphs has no "${word}". It has ${moods.join(", ")}.`);
  const skinOf = (keep?: (points: readonly number[]) => boolean): Shape => gripped(made("skin", keep), (["Left", "Right"] as Side[]).map((side) => ({
    bone: `${side}Hand`, wrist: placeOf(`${side}Hand`), palm: plus(placeOf(`${side}Hand`), [0, -0.1, 0]), thumb: plus(placeOf(`${side}Hand`), [0, 0, 0.1]), fingers: side === "Left" ? bones.LeftHand.to : bones.RightHand.to,
    ...(held.has(side) && { hold: set(held.get(side)!.at), edge: plus(set(held.get(side)!.at), [0, -held.get(side)!.radius, 0]) }) })));
  const names = Object.keys(bones);
  let whole: Shape | undefined;
  const lines = Object.fromEntries(Object.entries(base.lines).map(([name, [l, r]]) => {
    const [left, right] = [l.map((p) => points[p]!), r.map((p) => points[p]!)];
    return [name, ["mouth", "upperLip", "lowerLip"].includes(name) ? [...right.slice(1).reverse(), ...left] : { left, right }];
  })) as unknown as Human["lines"];
  const red = [...lines.upperLip, ...lines.lowerLip.slice(1, -1).reverse()];
  const front = Math.min(...red.map((p) => p[2])) - tall * 0.003;
  // How far forward the skin comes around the mouth, on a grid. What lies behind it is inside.
  const cell = tall * 0.0008;
  const wide = Math.max(...lines.mouth.map((p) => p[0])) * 1.4;
  const [floor, roof] = [Math.min(...red.map((p) => p[1])) - tall * 0.012, Math.min(...lines.underNose.left.map((p) => p[1])) - tall * 0.001];
  const across = Math.ceil((2 * wide) / cell);
  let ahead: Float64Array | undefined;
  const fronts = () => {
    if (ahead) return ahead;
    const up = Math.ceil((roof - floor) / cell);
    ahead = new Float64Array(across * up).fill(-Infinity);
    for (let f = 0; f < skin.faces.length; f += 4)
      for (const [i, j, k] of [[0, 1, 2], [0, 2, 3]] as const) {
        const [a, b, c] = [points[skin.faces[f + i]!]!, points[skin.faces[f + j]!]!, points[skin.faces[f + k]!]!];
        const twice = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        if (!twice) continue;
        const range = (axis: 0 | 1, from: number, most: number) => [Math.max(0, Math.floor((Math.min(a[axis], b[axis], c[axis]) - from) / cell - 0.5)), Math.min(most - 1, Math.ceil((Math.max(a[axis], b[axis], c[axis]) - from) / cell - 0.5))] as const;
        const [[x0, x1], [y0, y1]] = [range(0, -wide, across), range(1, floor, up)];
        for (let v = y0; v <= y1; v++)
          for (let h = x0; h <= x1; h++) {
            const [x, y] = [-wide + (h + 0.5) * cell, floor + (v + 0.5) * cell];
            const q = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / twice, r = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / twice;
            if (q >= 0 && r >= 0 && q + r <= 1) ahead[v * across + h] = Math.max(ahead[v * across + h]!, a[2] + (b[2] - a[2]) * q + (c[2] - a[2]) * r);
          }
      }
    return ahead;
  };
  return {
    bones,
    lines,
    inMouth([x, y, z]) {
      // The nape lies as far behind the lips, at the same height.
      return Math.abs(x) < wide && y > floor && y < roof && z > front - tall * 0.068 && z < fronts()[Math.floor((y - floor) / cell) * across + Math.floor((x + wide) / cell)]! - tall * 0.0018;
    },
    lips([x, y, z]) {
      if (z < front) return false;
      let inside = false;
      for (let k = 0, j = red.length - 1; k < red.length; j = k++) {
        const [a, b] = [red[k]!, red[j]!];
        if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
      }
      return inside;
    },
    get skin() {
      return (whole ??= skinOf());
    },
    bare(...which) {
      const wrong = which.find((b) => !names.includes(b));
      if (wrong || !which.length) throw new Error(`human: bare("${wrong ?? ""}") names no bone. The bones are ${names.join(", ")}.`);
      const own = (p: number) => Object.entries(pull(p)).reduce((s, [b, much]) => s + (which.includes(b) || which.includes(b.replace(/(Thumb|Index|Middle|Ring|Little)\d$/, "Hand")) ? much : 0), 0);
      return skinOf((f) => f.some((p) => own(p) > 0.04));
    },
    eyes(look = {}) {
      const { from, points: n } = partOf("eyes");
      return join(...(["Left", "Right"] as Side[]).map((side) => {
        const own = points.slice(from, from + n).filter((p) => (side === "Left" ? p[0] > 0 : p[0] < 0));
        const [low, high] = [0, 1, 2].map((a) => [Math.min(...own.map((p) => p[a]!)), Math.max(...own.map((p) => p[a]!))]).reduce<[number[], number[]]>(([l, h], [a, b]) => [[...l, a!], [...h, b!]], [[], []]);
        const middle = low.map((v, a) => (v + high[a]!) / 2) as unknown as Point;
        return eye((high[0]! - low[0]!) / 2, { size: 0.5, ...look }).at(...middle);
      })).follow("Head");
    },
    get lashes() {
      return made("lashes");
    },
    get teeth() {
      return made("teeth");
    },
    get tongue() {
      return made("tongue");
    },
    wear(where, { loose = 0.008, thick = 0.003, even = 4, cut = "body" } = {}) {
      if (typeof where !== "function") throw new Error("human: wear needs to know where the cloth is, as in wear(([x, y]) => y > 1 && Math.abs(x) < 0.6).");
      if (cut !== "body" && cut !== "straight" && cut !== "skirt") throw new Error(`human: wear cuts "body", "straight" or "skirt", and not ${JSON.stringify(cut)}.`);
      if (!Number.isSafeInteger(even) || even < 0) throw new Error("human: wear needs even to be a whole number from 0 up. Try even: 4.");
      if (!(Number.isFinite(thick) && thick > 0)) throw new Error("human: wear needs thick to be above 0, in metres. Try thick: 0.003.");
      const { from, points: n, faces } = partOf(cut === "skirt" ? "skirt" : "suit");
      const off = typeof loose === "function" ? loose : () => loose;
      const body = points.slice(from, from + n);
      if (cut !== "straight") return sewn(body, faces, where, off, thick, even, (p) => pull(from + p));
      const { above, by } = straight(body, bones);
      return sewn(body, faces, (p) => above(p) && where(p), off, thick, even, (p) => by(p, pull(from + p)));
    },
  };
}

/** Half the thickness of a finger, as a share of the height. */
const FLESH = 0.0048;
/** The ways that the three parts of a left thumb point, by what the hand does: over the fingers of a fist, around the other side of a staff. */
const THUMB: { [grip: string]: readonly Point[] } = {
  relaxed: [[0.62, -0.3, 0.72], [0.9, -0.27, 0.35], [0.96, -0.24, 0.12]],
  fist: [[0.7, -0.65, 0.3], [0.72, -0.69, -0.1], [0.35, -0.35, -0.87]],
  point: [[0.7, -0.65, 0.3], [0.72, -0.69, -0.1], [0.35, -0.35, -0.87]],
  hold: [[0.7, -0.6, 0.35], [0, 0, 0], [0, 0, -0.15]],
};
/** The shortest turn from one way to another. */
const swung = (from: Point, to: Point): Turn => {
  const [a, b] = [unit(from), unit(to)];
  const [axis, w] = [cross(a, b), 1 + dot(a, b)];
  const long = Math.sqrt(dot(axis, axis) + w * w);
  return [axis[0] / long, axis[1] / long, axis[2] / long, w / long];
};

/** How far each part of a finger is turned from how it lies in a relaxed hand, from the knuckle on. `chain` has its three joints and its tip. */
function bent(grip: Fingers, finger: string, chain: Point[], s: number, tall: number, held?: Point): Turn[] {
  const down = (degrees: number) => turned([0, 0, -degrees * s]);
  const parts = [0, 1, 2].map((k) => plus(chain[k + 1]!, chain[k]!, -1));
  const long = parts.map(length);
  // How far each part points down as it lies.
  const lies = parts.map(([x, y]) => atan2(-y, x * s) / RAD);
  // A hand at rest holds its fingers together, and a closed one lays them side by side.
  const aside = atan2(chain[1]![2] - chain[0]![2], (chain[1]![0] - chain[0]![0]) * s) / RAD;
  const lean = (much: number) => turned([0, aside * much * s, 0]);
  const to = (pitch: readonly number[], close = 1) => pitch.map((p, k) => after(down(p), after(lean(close), down(-lies[k]!))));
  const thumb = finger === "Thumb";
  if (thumb) {
    const ways = THUMB[typeof grip === "object" ? "hold" : grip];
    if (typeof grip === "string") return ways ? ways.map(([x, y, z], k) => swung(parts[k]!, [x * s, y, z])) : [STILL, STILL, STILL];
    // Around the other side of the staff, beside the first finger.
    let place = chain[0]!;
    return parts.map((part, k) => {
      const [x, y, z] = ways![k]!;
      const flat = Math.sqrt(1 - z * z);
      const [a, b] = k ? round(place, held!, grip.hold + tall * FLESH * 1.15, -1) : unit([x * s, y, 0]);
      const way: Point = [a * flat, b * flat, z];
      place = plus(place, way, long[k]!);
      return swung(part, way);
    });
  }
  if (grip === "relaxed") {
    const more = ["Index", "Middle", "Ring", "Little"].indexOf(finger);
    return to([12 + 4 * more, 32 + 8 * more, 48 + 11 * more], 0.75);
  }
  if (grip === "open" || (grip === "point" && finger === "Index")) return to([1, 4, 7], 0.2);
  if (typeof grip === "string") return to([78, 172, 236]);
  let place = chain[0]!;
  return to(long.map((l, k) => {
    // A finger is thickest at its root.
    const [x, y] = round(place, held!, grip.hold + tall * FLESH * [1.7, 1.3, 1][k]!, 1);
    place = plus(place, [x, y, 0], l);
    return atan2(-y, x * s) / RAD;
  }));
  /** The way from a place that passes a round staff so close that it touches, with the staff on the side of the palm, or for the thumb on the other. */
  function round(from: Point, at: Point, r: number, side: 1 | -1): Point {
    const [x, y] = [(at[0] - from[0]) * s, at[1] - from[1]];
    const off = Math.sqrt(x * x + y * y);
    const way = atan2(y, x) + side * asin(Math.min(r / off, 1));
    return [cos(way) * s, sin(way), 0];
  }
}

/** Moves the points of both lower legs to where the cloth of trousers falls: straight down from the calf, around the ankle and down to the
 * heel, a little higher in front, where it lies on the shoe. Says whether a place is above that hem, and what bones pull a point then. */
function straight(body: Point[], bones: Body): { above: (p: Point) => boolean; by: (p: number, pulls: { [bone: string]: number }) => { [bone: string]: number } } {
  const legs = body.map((): Side | undefined => undefined);
  let hem = (_: number) => 0;
  for (const side of ["Left", "Right"] as const) {
    const [knee, ankle] = [bones[`${side}LowerLeg`].from, bones[`${side}Foot`].from];
    const s = Math.sign(ankle[0]);
    const [end, calf] = [ankle[1] * 1.6, ankle[1] + (knee[1] - ankle[1]) * 0.72];
    const own = body.flatMap((p, k) => (p[0] * s > 0 && p[1] < knee[1] ? [k] : []));
    /** The middle and half the size of the leg at a height, front to back and from side to side. */
    const section = (y: number) => {
      const at = own.map((k) => body[k]!).filter((p) => Math.abs(p[1] - y) < (knee[1] - ankle[1]) * 0.05);
      const [xs, zs] = [at.map((p) => p[0]), at.map((p) => p[2])];
      const [a, b, c, d] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
      return [(a + b) / 2, (c + d) / 2, (b - a) / 2, (d - c) / 2] as const;
    };
    const [thin, wide] = [section(end + (knee[1] - ankle[1]) * 0.05), section(calf)];
    const lowest = (front: number) => ankle[1] * (0.55 + 0.4 * Math.min(Math.max(front, -1), 1));
    hem = (z) => lowest((z - wide[1]) / wide[3]);
    for (const k of own) {
      const [x, y, z] = body[k]!;
      legs[k] = side;
      const t = Math.min(Math.max((y - end) / (calf - end), 0), 1);
      const now = thin.map((a, i) => a + (wide[i]! - a) * t);
      const [out, front] = [(x - now[0]!) / now[2]!, (z - now[1]!) / now[3]!].map((a) => (y < end ? a / Math.max(1, Math.abs(a)) : a)) as [number, number];
      const low = lowest(front);
      const down = low + (knee[1] - low) * ((y - end) / (knee[1] - end));
      body[k] = t < 1 ? [wide[0] + out * wide[2], down, wide[1] + front * wide[3]] : [x, down, z];
    }
  }
  const by = (p: number, pulls: { [bone: string]: number }) => {
    const side = legs[p];
    const foot = side && pulls[`${side}Foot`];
    if (!foot) return pulls;
    const { [`${side}Foot`]: _, [`${side}LowerLeg`]: shin = 0, ...rest } = pulls;
    return { ...rest, [`${side}LowerLeg`]: shin + foot };
  };
  return { above: ([, y, z]) => y > hem(z), by };
}

/** Cloth around a body: the faces of `faces`, four points each, that lie where `where` says yes, cut along its edge, moved out and hemmed. */
function sewn(body: Point[], faces: Int32Array, where: (p: Point) => boolean, loose: (p: Point) => number, thick: number, even: number, pull: (p: number) => { [bone: string]: number }): Shape {
  const co = body.slice();
  const pulls = body.map((_, p) => pull(p));
  const middle = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const between = (a: number, b: number, t: number) => {
    const out: { [bone: string]: number } = {};
    for (const [p, much] of [[a, 1 - t], [b, t]] as const) for (const [bone, x] of Object.entries(pulls[p]!)) out[bone] = (out[bone] ?? 0) + x * much;
    return out;
  };
  /** 1 within, -1 outside, and 0 on the edge itself. */
  const state = body.map((p): number => (where(p) ? 1 : -1));
  if (!state.includes(1)) throw new Error("human: wear covers nothing. Its place is told in metres, with the arms straight out: the waist of someone 1.7 m tall is at y = 1.05, and a wrist at x = 0.68.");
  const four = (f: number) => [faces[f]!, faces[f + 1]!, faces[f + 2]!, faces[f + 3]!] as const;
  const edges = new Map<string, [number, number]>();
  for (let f = 0; f < faces.length; f += 4) four(f).forEach((a, k, own) => {
    const b = own[(k + 1) % 4]!;
    edges.set(a < b ? `${a},${b}` : `${b},${a}`, a < b ? [a, b] : [b, a]);
  });
  /** How far the edge of the cloth is from `a`, which is within, to `b`, which isn't. */
  const cut = (a: number, b: number) => {
    let [low, high] = [0, 1];
    for (let k = 0; k < 14; k++) where(middle(body[a]!, body[b]!, (low + high) / 2)) ? (low = (low + high) / 2) : (high = (low + high) / 2);
    return low;
  };
  // Where the edge passes close to a point, that point goes there: it would leave a sliver.
  const crossing = [...edges.values()].flatMap(([a, b]) => (state[a] === state[b] ? [] : [state[a] === 1 ? [a, b] : [b, a]])).map(([a, b]) => [a!, b!, cut(a!, b!)] as const);
  for (const [near, a, b] of [[(t: number) => t < 0.3, 0, 1], [(t: number) => t > 0.7, 1, 0]] as const)
    for (const c of crossing) {
      const [own, to] = [c[a], c[b]];
      if (!near(c[2]) || state[own] !== (a ? -1 : 1) || state[to] !== (a ? 1 : -1)) continue;
      const t = a ? 1 - c[2] : c[2];
      co[own] = middle(body[own]!, body[to]!, t), (pulls[own] = between(own, to, t)), (state[own] = 0);
    }
  const cuts = new Map<string, number>();
  for (const [a, b, t] of crossing) if (state[a] === 1 && state[b] === -1) cuts.set(`${a},${b}`, co.push(middle(body[a]!, body[b]!, t)) - 1), pulls.push(between(a, b, t));
  const kept: number[][] = [];
  for (let f = 0; f < faces.length; f += 4) {
    const own = four(f);
    if (!own.some((p) => state[p] === 1)) continue;
    kept.push(own.flatMap((a, k) => {
      const b = own[(k + 1) % 4]!;
      const met = state[a]! * state[b]! === -1 ? [cuts.get(state[a] === 1 ? `${a},${b}` : `${b},${a}`)!] : [];
      return state[a]! >= 0 ? [a, ...met] : met;
    }));
  }
  if (!kept.length) throw new Error("human: wear covers nothing after cutting the edge. Give it a wider patch of cloth.");
  const ways = (at: readonly Point[]) => {
    const out = at.map((): Point => [0, 0, 0]);
    for (const f of kept) {
      let n: Point = [0, 0, 0];
      for (let k = 2; k < f.length; k++) n = plus(n, cross(plus(at[f[k - 1]!]!, at[f[0]!]!, -1), plus(at[f[k]!]!, at[f[0]!]!, -1)));
      for (const p of f) out[p] = plus(out[p]!, n);
    }
    return out.map((n) => (length(n) ? unit(n) : n));
  };
  const near = co.map(() => new Set<number>());
  const once = new Map<string, [number, number]>();
  for (const f of kept) f.forEach((a, k) => {
    const b = f[(k + 1) % f.length]!;
    near[a]!.add(b), near[b]!.add(a);
    once.has(`${b},${a}`) ? once.delete(`${b},${a}`) : once.set(`${a},${b}`, [a, b]);
  });
  const hem = new Set([...once.values()].flat());
  const out = ways(co);
  const off = co.map((p) => loose(p));
  if (!off.every(Number.isFinite)) throw new Error("human: wear needs loose in metres at every point. Try loose: 0.008.");
  let at = co.map((p, k) => plus(p, out[k]!, off[k]!));
  for (let k = 0; k < even; k++) {
    at = at.map((p, i) => {
      // A hem stands off as far as the cloth beside it, and stays as high.
      if (hem.has(i)) return plus(co[i]!, [...near[i]!].reduce((s, j) => plus(s, plus(at[j]!, co[j]!, -1)), [0, 0, 0] as Point), 1 / near[i]!.size);
      if (!near[i]!.size) return p;
      const sum = [...near[i]!].reduce((s, j) => plus(s, at[j]!), [0, 0, 0] as Point);
      return middle(p, plus([0, 0, 0], sum, 1 / near[i]!.size), 0.6);
    });
    // Nowhere does the body come through.
    at = at.map((p, i) => {
      const far = dot(plus(p, co[i]!, -1), out[i]!);
      return far < off[i]! * 0.6 ? plus(p, out[i]!, off[i]! * 0.6 - far) : p;
    });
  }
  // The hem: over the edge, and a little way back on the inside.
  const now = ways(at);
  const [rim, inside] = [new Map<number, number>(), new Map<number, number>()];
  for (const p of hem) {
    const within = [...near[p]!].filter((j) => !hem.has(j));
    const to = within.length ? plus([0, 0, 0], within.reduce((s, j) => plus(s, at[j]!), [0, 0, 0] as Point), 1 / within.length) : plus(at[p]!, now[p]!, -thick);
    const long = length(plus(to, at[p]!, -1)) || 1;
    rim.set(p, at.push(plus(at[p]!, now[p]!, -thick)) - 1), pulls.push(pulls[p]!);
    inside.set(p, at.push(plus(middle(at[p]!, to, Math.min(1, 0.025 / long)), now[p]!, -thick * 1.4)) - 1), pulls.push(pulls[p]!);
  }
  for (const [a, b] of once.values()) kept.push([b, a, rim.get(a)!, rim.get(b)!], [rim.get(b)!, rim.get(a)!, inside.get(a)!, inside.get(b)!]);
  const used = new Map<number, number>();
  const named = kept.map((f) => f.map((p) => (used.has(p) || used.set(p, used.size), used.get(p)!)));
  const order = [...used.keys()];
  let k = 0;
  return mesh(order.map((p) => at[p]!), named).follow(() => pulls[order[k++]!]!).smooth(70);
}
