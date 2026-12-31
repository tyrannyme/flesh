import assert from "node:assert/strict";
import test from "node:test";
import { MATERIAL, SHARP, UV } from "../src/ts/kernel.ts";
import { moments, night, picture, type Camera, type Wireframe } from "../src/ts/picture.ts";
import { glb } from "../src/ts/glb.ts";
import { read } from "../src/ts/read.ts";
import { png } from "../src/ts/png.ts";
import * as shapes from "../src/ts/shape.ts";
import { box, join, material, Shape, store } from "../src/ts/shape.ts";
import { eye } from "../src/ts/eye.ts";

const SIZE = 64;
const front: Camera = { at: [0, 0, 10], to: [0, 0, 0], wide: 0.4 };
/** The colour of one pixel of what a camera sees: red, green and blue. */
const seen = (shape: Shape, camera: Camera, x = 32, y = 32, sides = true) => {
  const { rgb } = picture([{ name: "it", shape, parts: [] }], { size: SIZE, cameras: [camera], bare: true, sides, ground: "#000000" });
  return Array.from(rgb.subarray((y * SIZE + x) * 3, (y * SIZE + x) * 3 + 3));
};
const nothing = (c: number[]) => c.every((x) => x === 0);

test("a camera sees what is before it, as large as it is wide, and nothing behind it", () => {
  const red = box(2, 2, 2).of(material("red", "#ff0000"));
  // Four metres show in 64 pixels at the middle of the box, so its front is a little over half of them.
  assert.ok(!nothing(seen(red, front)) && !nothing(seen(red, front, 17, 32)));
  assert.ok(nothing(seen(red, front, 12, 32)));
  // Away from it, and with a wall running past the camera on both sides.
  assert.ok(nothing(seen(red, { ...front, to: [0, 0, 20] })));
  const long = box(1, 1, 40).at(0, -1.5, 0).of(material("red", "#ff0000"));
  assert.ok(!nothing(seen(long, { at: [0, 0, 0], to: [0, 0, -1], wide: 2 }, 32, 50)));
  assert.ok(nothing(seen(long, { at: [0, 0, 0], to: [0, 0, -1], wide: 2 }, 32, 10)));
});

test("a camera looks where it is pointed, not at the middle of the model", () => {
  const red = box(2, 2, 2).of(material("red", "#ff0000"));
  const past: Camera = { at: [2, 0, 10], to: [2, 0, 0], wide: 0.4 };
  assert.ok(nothing(seen(red, past)));
  assert.ok(!nothing(seen(red, past, 10, 32)));
  // From above and from below, the front is at the bottom of the picture.
  const nose = box(1, 1, 1).at(0, 0, 1).of(material("red", "#ff0000"));
  for (const y of [10, -10]) {
    const camera: Camera = { at: [0, y, 0], to: [0, 0, 0], wide: 0.4 };
    assert.ok(!nothing(seen(nose, camera, 32, 48)));
    assert.ok(nothing(seen(nose, camera, 32, 16)));
  }
});

/** One square across the front, a metre each way, with its picture the right way up. */
const sheet = (of: number) =>
  new Shape({
    co: Float64Array.of(-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0),
    starts: Int32Array.of(0, 4),
    corners: Int32Array.of(0, 1, 2, 3),
    layers: [{ id: MATERIAL, on: 1, width: 1, mixes: false, data: Float64Array.of(of) }, { id: UV, on: 2, width: 2, mixes: true, data: Float64Array.of(0, 0, 1, 0, 1, 1, 0, 1) }],
  });

test("the back of a face shows only where its material has two sides, or nobody asked for the difference", () => {
  const behind: Camera = { ...front, at: [0, 0, -10] };
  const one = sheet(store(material("red", "#ff0000")));
  assert.ok(!nothing(seen(one, front)));
  assert.ok(nothing(seen(one, behind)));
  assert.ok(!nothing(seen(one, behind, 32, 32, false)));
  assert.ok(!nothing(seen(sheet(store(material("red", "#ff0000", { double: true }))), behind)));
});

test("clear pixels cut a face out, and what is behind it shows", () => {
  // The left half is solid, the right half clear.
  const image = { name: "half", hard: true, png: png({ width: 2, height: 1, rgb: Uint8Array.of(255, 255, 255, 255, 255, 255, 255, 0) }) };
  const card = sheet(store(material("card", "#ffffff", { image, cut: true })));
  assert.ok(!nothing(seen(card, front, 24)));
  assert.ok(nothing(seen(card, front, 40)));
  const [r, g] = seen(join(card, box(2, 2, 0.1).at(0, 0, -1).of(material("red", "#ff0000"))), front, 40) as [number, number];
  assert.ok(r > 100 && g < 60, `${r}, ${g} is red`);
});

test("a triangle thinner than a pixel shows the colour of the place it is seen at, not one from along it", () => {
  // The left half is red, the right half green, on a square of slivers that all run from one side to the other.
  const image = { name: "half", hard: true, png: png({ width: 2, height: 1, rgb: Uint8Array.of(255, 0, 0, 255, 0, 255, 0, 255) }) };
  const n = 300, rows = Array.from({ length: n + 1 }, (_, k) => (2 * k) / n - 1);
  const triangles = rows.slice(1).flatMap((_, k) => [[2 * k, 2 * k + 1, 2 * k + 3], [2 * k, 2 * k + 3, 2 * k + 2]]);
  const slivers = new Shape({
    co: Float64Array.from(rows.flatMap((y) => [-1, y, 0, 1, y, 0])),
    starts: Int32Array.from({ length: triangles.length + 1 }, (_, k) => 3 * k),
    corners: Int32Array.from(triangles.flat()),
    layers: [
      { id: MATERIAL, on: 1, width: 1, mixes: false, data: new Float64Array(triangles.length).fill(store(material("half", "#ffffff", { image }))) },
      { id: UV, on: 2, width: 2, mixes: true, data: Float64Array.from(triangles.flat().flatMap((v) => [v % 2, 0.5])) },
    ],
  }).lean(20);
  const { rgb } = picture([{ name: "it", shape: slivers, parts: [] }], { size: SIZE, cameras: [front], bare: true, ground: "#000000" });
  const [s, c] = [Math.sin(Math.PI / 9), Math.cos(Math.PI / 9)], metre = 16;
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const [px, py] = [(x + 0.5 - SIZE / 2) / metre, (SIZE / 2 - y - 0.5) / metre];
      const [along, across] = [px * c - py * s, px * s + py * c];
      if (Math.abs(along) < 0.15 || Math.abs(along) > 0.9 || Math.abs(across) > 0.9) continue;
      const [r, g] = rgb.subarray((y * SIZE + x) * 3) as unknown as [number, number];
      assert.ok(along < 0 ? r > 2 * g : g > 2 * r, `${r}, ${g} at ${x}, ${y}`);
    }
});

test("without a floor, the front, the back and the sides of a thing are about as bright, and what faces down is dark", () => {
  const cube = box(1, 1, 1).of(material("grey", "#808080", { rough: 1 }));
  const from = (x: number, y: number, z: number) => seen(cube, { at: [x, y, z], to: [0, 0, 0], wide: 0.4 })[1]!;
  const sides = [from(0, 0, 10), from(0, 0, -10), from(10, 0, 0), from(-10, 0, 0)];
  assert.ok(Math.max(...sides) - Math.min(...sides) < 20, `${sides}`);
  assert.ok(from(0, 10, 0) > Math.max(...sides) && from(0, -10, 0) < Math.min(...sides) - 30);
});

const four = (shape: Shape, options = {}) => picture([{ name: "it", shape, parts: [] }], { size: 240, sides: true, ...options });
/** The green of a pixel in the picture of one of the four sides. */
const green = (p: { width: number; height: number; rgb: Uint8Array }, view: number, x: number, y: number) => p.rgb[(y * p.width + view * p.height + x) * 3 + 1]!;

test("the same model gives the same picture, byte for byte", () => {
  const some = join(box(1, 1, 1).of(material("grey", "#808080")), box(3, 0.1, 3).down(0.6).of(material("clear", "#80c0ff", { glass: 0.5 })));
  assert.deepEqual(four(some).rgb, four(some).rgb);
});

test("a flat side has one shade, also where the sun only grazes it", () => {
  const p = four(box(0.8, 0.8, 0.8).up(0.55).of(material("violet", "#9060b0")), { size: 360, floor: 0 });
  // The right side of the box as the third picture shows it, from behind.
  let steps = 0;
  for (let y = 120; y < 220; y++) for (let x = 240; x < 300; x++) if (Math.abs(green(p, 2, x, y) - green(p, 2, x + 1, y)) > 1) steps++;
  assert.equal(steps, 0);
});

test("the shade of the floor along the foot of a box is even", () => {
  const p = four(box(2.01, 1, 1).up(0.5).of(material("green", "#60a060")), { size: 360, from: [[-0.62, 0.38, -1]] });
  const at = (x: number, y: number, c: number) => p.rgb[(y * p.width + x) * 3 + c]!;
  // Where the box ends in each column, going up from below: the floor is grey and the box is not.
  const foot = Array.from({ length: 170 }, (_, i) => {
    let y = 359;
    while (y > 1 && at(70 + i, y, 1) - at(70 + i, y, 0) < 12) y--;
    return at(70 + i, y + 1, 1);
  });
  const mean = (i: number, r: number) => foot.slice(i - r, i + r + 1).reduce((a, b) => a + b) / (2 * r + 1);
  for (let i = 14; i < foot.length - 14; i++) assert.ok(Math.abs(mean(i, 2) - mean(i, 14)) < 6, `${i}: ${foot}`);
  assert.ok(mean(80, 14) < 130, "the foot has a shade");
});

test("a slit between two boxes, and a box that is inside out, show", () => {
  const sand = material("sand", "#c0a060");
  const whole = green(four(box(2, 1, 1).of(sand), { from: [[0, 0, 1]] }), 0, 120, 120);
  const slit = green(four(join(box(1, 1, 1).at(-0.51, 0, 0), box(1, 1, 1).at(0.51, 0, 0)).of(sand), { from: [[0, 0, 1]] }), 0, 120, 120);
  assert.ok(Math.abs(slit - whole) > 20, `${slit} is a line on ${whole}`);
  const one = box(1, 1, 1).of(sand);
  const inner = new Shape({ ...one.mesh, corners: one.mesh.corners.slice() });
  for (let f = 0; f + 1 < inner.mesh.starts.length; f++) inner.mesh.corners.subarray(inner.mesh.starts[f], inner.mesh.starts[f + 1]).reverse();
  assert.ok(green(four(inner, { from: [[0, 0, 1]] }), 0, 120, 120) < green(four(one, { from: [[0, 0, 1]] }), 0, 120, 120) - 40);
});

test("in the light of a drawing a ball has one hard shade, a bright edge on each side, and ink stays ink", () => {
  const flat = (color: string) => material(`flat ${color}`, color, { unlit: true });
  const { ball } = shapes;
  const look = (color: string, from: [number, number, number]) => picture([{ name: "it", shape: ball(1, 48).of(flat(color)), parts: [] }], { size: 400, from: [from], ...night(6) }).rgb;
  const at = (rgb: Uint8Array, x: number, y: number) => [...rgb.subarray((y * 400 + x) * 3, (y * 400 + x) * 3 + 3)];
  // The lamp goes along with the camera: from every side the same.
  for (const from of [[0, 0, 1], [1, 0, 0], [-1, 0, -1]] as [number, number, number][]) {
    const rgb = look("#808080", from);
    const row = Array.from({ length: 400 }, (_, x) => at(rgb, x, 200));
    const inside = row.flatMap((c, x) => (x > 50 && x < 350 ? [c] : []));
    const lit = inside.filter(([r, g, b]) => Math.abs(r! - 128) < 3 && Math.abs(g! - 128) < 3 && Math.abs(b! - 128) < 3).length;
    assert.ok(lit > 160, `${lit}`);
    assert.ok(row.some(([r, g], x) => x < 80 && r! > 220 && g! < 140), "a pink edge on the left");
    assert.ok(row.some(([r, , b], x) => x > 320 && b! > 220 && r! < 180), "a blue edge on the right");
  }
  assert.ok(Math.max(...at(look("#050305", [0, 0, 1]), 200, 200)) < 12);
});

test("unused materials between two faces do not change their picture", () => {
  const pair = (a: string, b: string, gap: number) => {
    const left = box(1, 1, 1).at(-0.6, 0, 0).of(material(a, "#df6123"));
    for (let i = 0; i < gap; i++) store(material(`unused${i}`, "#48afe6", { glow: "#00ffff" }));
    return join(left, box(1, 1, 1).at(0.6, 0, 0).of(material(b, "#4fa047")));
  };
  const first = four(pair("a", "b", 0), { size: 64 });
  assert.deepEqual(four(pair("c", "d", 20), { size: 64 }).rgb, first.rgb);
});

test("a line lies around every triangle, on grey clay whatever the model is made of", () => {
  const red = box(1, 1, 0.1).of(material("glass", "#ff2010", { glass: 0.8, glow: "#ffffff" }));
  const { rgb } = picture([{ name: "it", shape: red, parts: [] }], { size: 200, cameras: [{ at: [0, 0, 10], to: [0, 0, 0], wide: 0.12 }], bare: true, triangles: true });
  const at = (x: number, y: number) => Array.from(rgb.subarray((y * 200 + x) * 3, (y * 200 + x) * 3 + 3));
  // The front is two triangles: along one of its diagonals there is a line, and on both sides of it clay.
  const dark = (x: number, y: number) => Math.min(...[-1, 0, 1].map((k) => at(x + k, y)[0]!)) < 90;
  assert.notEqual(dark(70, 70), dark(70, 130));
  for (const [x, y] of [[100, 60], [60, 100], [140, 100], [100, 140]] as const) {
    const [r, g, b] = at(x, y) as [number, number, number];
    assert.ok(r > 130 && r === g && g === b, `clay at ${x}, ${y}, not ${r}, ${g}, ${b}`);
  }
  // The outer edge has one too, half of it over the ground.
  assert.ok([15, 16, 17].some((x) => at(x, 90)[0]! < 130));
});

test("face edges keep the join between two quads, hard edges keep only a crease, and neither shows through clay", () => {
  const sheet = (z: number) => shapes.mesh([[-1, -1, z], [0, -1, 0], [1, -1, z], [-1, 1, z], [0, 1, 0], [1, 1, z]], [[0, 1, 4, 3], [1, 2, 5, 4]]);
  const flat = sheet(0);
  const bent = sheet(-0.6);
  const parts = (shape: Shape) => [{ name: "sheet", shape, parts: [] }];
  const options = { size: 512, cameras: [front], bare: true };
  const line = (shape: Shape, wireframe: Wireframe, x = 255) => picture(parts(shape), { ...options, wireframe }).rgb[(256 * 512 + x) * 3]! < 120;
  assert.ok(line(flat, "triangles", 191) && !line(flat, "faces", 191));
  assert.ok(line(flat, "faces") && !line(flat, "hard"));
  assert.ok(line(flat, "hard", 128), "open border");
  assert.ok(line(bent, "hard") && !line(bent.smooth(), "hard"));
  const marked = new Shape({ ...flat.mesh, layers: [{ id: SHARP, on: 2, width: 1, mixes: false, data: Float64Array.of(0, 1, 0, 0, 0, 0, 0, 0) }] });
  assert.ok(line(marked, "hard", 256), "a mark on the left also draws the right half");
  const hidden = join(bent, box(0.5, 0.5, 0.3).at(0, 0, 1));
  assert.ok(!line(hidden, "faces") && !line(hidden, "hard"));
  const fromFile = read(glb("sheet", parts(bent)).bytes);
  const draw = (wireframe: Wireframe) => picture(fromFile, { ...options, wireframe }).rgb;
  assert.deepEqual(draw("faces"), draw("triangles"));
  assert.deepEqual(draw("triangles"), picture(fromFile, { ...options, triangles: true }).rgb);
  assert.ok(draw("hard")[(256 * 512 + 255) * 3]! < 120);
  const smooth = read(glb("sheet", parts(bent.smooth())).bytes);
  assert.ok(picture(smooth, { ...options, wireframe: "hard" }).rgb[(256 * 512 + 255) * 3]! > 140);
});

test("one concave face has a line around its notch and none across its middle", () => {
  const ell = shapes.mesh([[-1, -1, 0], [1, -1, 0], [1, 0, 0], [0, 0, 0], [0, 1, 0], [-1, 1, 0]], [[0, 1, 2, 3, 4, 5]]);
  const { rgb } = four(ell, { cameras: [front], bare: true, wireframe: "faces" });
  const dark = (x: number, y: number) => rgb[(y * 240 + x) * 3]! < 120;
  assert.ok(dark(119, 90) && dark(150, 120));
  for (let y = 62; y < 178; y++) for (let x = 62; x < 178; x++) if (x < 118 || y > 121) assert.ok(!dark(x, y));
});

test("moments draws the chosen edges in every pose", () => {
  const one = [{ name: "it", shape: shapes.drum(1, 1, 16), parts: [] }];
  const strip = (wireframe: Wireframe) => moments([one, one], 0, 96, { ...night(2), wireframe }).rgb;
  const faces = strip("faces");
  const hard = strip("hard");
  const darker = [0, 0];
  for (let i = 0; i < faces.length; i += 3) if (faces[i]! + 50 < hard[i]!) darker[Math.floor(i / (96 * 3)) % 2]!++;
  assert.ok(darker[0]! > 50 && darker[0] === darker[1]);
});

test("the lids of an eye that hangs in the open close behind it", () => {
  const it = eye(0.1, { lid: "#00ff00", open: 1 });
  for (const at of [[0, 0, -10], [2, 0, -9], [-2, 5, -8], [0, 4, -9], [2, -5, -8]] as const) {
    const { rgb } = picture([{ name: "it", shape: it, parts: [] }], { size: 120, cameras: [{ at, to: [0, 0, 0], wide: 0.03 }], bare: true, ground: "#000000" });
    let green = 0;
    for (let k = 0; k < rgb.length; k += 3) {
      assert.ok(rgb[k]! <= rgb[k + 1]! / 2 + 4, `nothing but lid from ${at}, not ${rgb.subarray(k, k + 3)}`);
      green += +(rgb[k + 1]! > 20);
    }
    assert.ok(green > 3000, `the lid shows from ${at}: ${green}`);
  }
});

test("two masks can cut the same picture at different thresholds, after the material tint", () => {
  const image = { name: "red", hard: true, png: png({ width: 2, height: 1, rgb: Uint8Array.of(255, 0, 0, 64, 255, 0, 0, 192) }) };
  const card = (cutoff: number, alpha: number) => sheet(store({ ...material("mask", "#fff", { image, cut: true }), cutoff, alpha }));
  const both = join(card(0.2, 1).left(1), card(0.4, 0.5).right(1));
  assert.ok(seen(both, front, 8)[0]! > 100);
  assert.ok(nothing(seen(both, front, 56)));
  assert.ok(seen(card(0, 0), front, 23)[0]! > 100);
  assert.ok(nothing(seen(card(0.75, 0.6), front, 40)));
});

test("a clear patch shows a second pane, and a translucent one mixes with it", () => {
  const pane = (r: number, g: number, left: number, right: number) => {
    const image = { name: "glass", hard: true, png: png({ width: 2, height: 1, rgb: Uint8Array.of(r, g, 0, left, r, g, 0, right) }) };
    return sheet(store({ ...material("glass", "#fff", { image, unlit: true }), pane: true }));
  };
  const behind = pane(0, 255, 255, 254).back(0.1);
  const near = pane(255, 0, 0, 128);
  for (const both of [join(behind, near), join(near, behind)]) {
    assert.deepEqual(seen(both, front, 22), seen(behind, front, 22));
    const [r, g] = seen(both, front, 42);
    assert.ok(r! > 95 && Math.abs(r! - g!) < 5, String([r, g]));
  }
});

test("a normal map with zero strength shades a flat sheet like one without bumps", () => {
  const bumps = { name: "grain", hard: true, png: png({ width: 1, height: 1, rgb: Uint8Array.of(230, 128, 206) }) };
  const white = material("face", "#fff");
  const face = (scale: number) => sheet(store({ ...white, bumps, bumpScale: scale }));
  const flat = seen(sheet(store(white)), front);
  assert.notDeepEqual(seen(face(1), front), flat);
  assert.deepEqual(seen(face(0), front), flat);
});

test("the triangles of a translucent sheet leave no seam down the middle", () => {
  const image = { name: "glass", hard: true, png: png({ width: 1, height: 1, rgb: Uint8Array.of(255, 0, 0, 128) }) };
  const pane = sheet(store({ ...material("glass", "#fff", { image, unlit: true }), pane: true }));
  const beside = seen(pane, front, 23, 30)[0]!;
  for (const y of [23, 40]) assert.ok(Math.abs(seen(pane, front, 23, y)[0]! - beside) <= 1);
});
