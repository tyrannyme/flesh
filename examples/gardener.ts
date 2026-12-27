import { ball, blend, curve, eye, finish, hand, handOf, join, lathe, moving, person, plate, reach, tube, type Point, type Shape } from "flesh";

// An old gardener who wears his flowerpot, and waters the seedling on his own head with a can whose neck he bent for it.
const [SKIN, ROBE, TRIM, WOOL, CLAY, ZINC] = ["#dba07a", "#66764a", "#dcc897", "#f1e9da", "#c4683f", "#8b979a"];
const bones = person(1.2, { heads: 3 });
const [, high] = bones.LeftHand.from;
const trunk = ["Root", "Hips", "Spine", "Chest"]; // the hem stays on the ground while the hips sway

// ---------- clothes: one tube from the neck to the hem, one from each shoulder to the cuff
const robe = tube([[0, 0.8, 0], [0, 0.72, 0], [0, 0.58, 0.012], [0, 0.44, 0.015], [0, 0.25, 0.005], [0, 0.02, 0]],
  [[0.07, 0.07], [0.13, 0.1], [0.122, 0.116], [0.15, 0.147], [0.22, 0.2], [0.29, 0.265]], 33,
  { smooth: 3, hollow: 0.02, folds: { count: 11, depth: [0, 0, 0, 0.02, 0.1, 0.2] } }).color(ROBE).paintFaces(([, y]) => (y < 0.075 ? TRIM : undefined)).cloth().follow(trunk);
const belt = tube([[0, 0.478, 0.014], [0, 0.44, 0.015]], [[0.158, 0.154], [0.169, 0.165]], 32).round(0.012, 1).color(TRIM).cloth().follow(trunk);
const shoe = ball(0.062, 18).scale(0.9, 0.8, 1.5).at(0, 0.035, 0).move(([x, y, z]) => [x, Math.max(y, 0), z]).color("#5a4234").leather();
const sleeve = join(ball(0.045, 12).scale(0.3, 1.25, 1.05).at(0.46, high - 0.01, 0).color("#47532f"), tube([[0.05, 0.71, 0], [0.15, 0.717, 0], [0.24, high, 0], [0.324, high, 0], [0.4, high, 0], [0.475, high, 0]],
  [[0.07, 0.06, 0.07], [0.07, 0.062, 0.075], [0.062, 0.054, 0.075], [0.058, 0.05, 0.08], [0.056, 0.05, 0.08], [0.062, 0.054, 0.092]], 20,
  { smooth: 3, hollow: 0.012 }).color(ROBE).paintFaces(([x]) => (x > 0.452 ? TRIM : undefined))).cloth().follow(["Chest", "LeftUpperArm", "LeftLowerArm"]);

// ---------- head: skull, cheeks, nose, ears and neck in one skin
const skull = blend(0.02, ball(0.155, 40).scale(1, 1.02, 0.95).at(0, 0.96, 0.015), tube([[0, 0.72, 0], [0, 0.88, 0.005]], [0.06, 0.065], 20),
  ball(0.055, 24).at(0.08, 0.93, 0.105).mirror().color(SKIN), [ball(0.036, 24).scale(1.05, 0.92, 1.1).at(0, 0.94, 0.178).color("#d18360"), 0.014],
  [ball(0.045, 24).scale(0.42, 1.25, 0.85).spin(-38).at(0.172, 0.955, 0.005).mirror(), 0.016], { triangles: 1800 }).color(SKIN).skin().follow("Head");
const eyes = eye(0.04, { apart: 0.118, iris: "#4f7a35", lid: "#cd8b64", open: 0.8 }).at(0, 0.992, 0.13).follow("Head");
const brow = tube([[0.024, 1.044, 0.152], [0.06, 1.058, 0.146], [0.108, 1.035, 0.118]], [0.009, 0.017, 0.005], 12, { smooth: 4 }).mirror().color(WOOL).skin(0.9)
  .morph("lift", ([x, y, z]) => [x, y + 0.02, z - 0.008]).morph("squeeze", ([x, y, z]) => [x * 0.93, y - 0.045 + Math.abs(x) * 0.26, z + 0.01]).follow("Head");
const beard = tube([[0, 0.892, 0.04], [0, 0.85, 0.07], [0, 0.77, 0.1], [0, 0.68, 0.135], [0.01, 0.61, 0.165]], [[0.135, 0.11], [0.155, 0.112], [0.14, 0.09], [0.09, 0.06], [0.008, 0.008]], 28,
  { smooth: 3, up: [0, 0, 1], folds: { count: 7, depth: [0, 0.08, 0.18, 0.24, 0.1], sharp: true } }).color(WOOL).skin(0.9).follow("Head");
const lip = tube([[0.002, 0.908, 0.186], [0.045, 0.898, 0.184], [0.095, 0.88, 0.155], [0.14, 0.898, 0.118]], [0.016, 0.024, 0.018, 0.003], 12, { smooth: 3 }).mirror().color(WOOL).skin(0.9)
  .morph("smile", ([x, y, z]) => [x * 1.04, y + 1.6 * x * x, z]).follow("Head");

const mouth = ball(0.03, 16).scale(1.25, 0.75, 0.6).at(0, 0.873, 0.12).color("#7d3330").skin(0.9)
  .morph("laugh", ([x, y, z]) => [x * 1.35, y - 0.007 + 9 * x * x, z + 0.052]).follow("Head");

// ---------- the pot he wears, and what grows in it
const pot = lathe([[0.1, 1.02], [0.122, 1.02], [0.15, 1.16], [0.172, 1.165], [0.176, 1.215], [0.155, 1.215], [0.15, 1.2], [0.08, 1.213], [0, 1.216]], 36,
  [CLAY, CLAY, CLAY, CLAY, CLAY, CLAY, "#5b4030", "#5b4030"]).rough(0.9).follow("Head");
const leaf = plate(curve([[0, 0], [0.044, 0.045], [0.04, 0.105], [0, 0.16], [-0.04, 0.105], [-0.044, 0.045]], 2, { closed: true }), 0.008).subdivide(1, 1).move(([x, y, z]) => [x, y, z + 2 * x * x]);
const stem = tube([[0, 0, 0], [0.006, 0.05, 0], [-0.003, 0.1, 0], [0, 0.155, 0]], [0.015, 0.013, 0.011, 0.009], 10, { smooth: 3 });
const seedling = (...[up, one, two]: Point[][]) => join(stem.along(up!), leaf.along(one!), leaf.scale(0.85).along(two!)); // one plant, drawn in three moods
const thirsty = seedling([[0, 1.18, 0], [0.012, 1.225, 0], [0.05, 1.262, 0], [0.105, 1.262, 0]], [[0.1, 1.262, 0], [0.15, 1.26, 0], [0.194, 1.226, 0], [0.206, 1.13, 0]],
  [[0.1, 1.262, 0], [0.103, 1.264, -0.04], [0.108, 1.246, -0.09], [0.11, 1.216, -0.125]]); // limp over the rim
const waking = seedling([[0, 1.18, 0], [0.006, 1.235, 0], [0.025, 1.285, 0], [0.065, 1.31, 0]], [[0.062, 1.308, 0], [0.11, 1.325, 0], [0.16, 1.315, 0], [0.2, 1.28, 0]],
  [[0.062, 1.308, 0], [0.055, 1.33, -0.045], [0.045, 1.33, -0.09], [0.035, 1.305, -0.13]]);
const sprout = seedling([[0, 1.18, 0], [0.006, 1.23, 0], [-0.003, 1.28, 0], [0, 1.335, 0]], [[0, 1.325, 0], [0.05, 1.35, 0], [0.095, 1.39, 0], [0.125, 1.435, 0]],
  [[0, 1.328, 0], [-0.03, 1.352, -0.02], [-0.06, 1.388, -0.035], [-0.08, 1.43, -0.045]]).morph("thirsty", thirsty).morph("waking", waking).color("#8fbf4e").leaf().follow("Head");

// ---------- the can hangs from his right hand, its handle along the thumb: drawn as he holds it, then turned to the hand as it was made
const [handL, handR] = [hand(bones, "LeftHand"), hand(bones, "RightHand", { pose: { hold: 0.012 } })];
const { at: grip, radius } = handOf(handR)[0]!.hold!;
const [ROSE, TIP]: [Point, number] = [[0.13, 0.65, -0.18], 27]; // where the water comes out, and how far he tips the can
const can = join(
  lathe([[0, -0.2], [0.082, -0.2], [0.088, -0.19], [0.074, -0.075], [0.06, -0.06], [0.05, -0.06], [0.06, -0.08], [0, -0.09]], 28),
  tube([[-0.066, -0.075, 0], [-0.055, -0.01, 0], [0, 0, 0], [0.055, -0.01, 0], [0.066, -0.075, 0]], radius, 10, { smooth: 4 }),
  tube([[-0.06, -0.17, 0], [-0.17, -0.1, 0], [-0.18, 0.22, -0.05], [-0.09, 0.6, -0.12], [0.05, 0.69, -0.17], [0.13, 0.64, -0.18]], [0.032, 0.029, 0.023, 0.019, 0.017, 0.017], 14, { smooth: 4 }),
  lathe([[0, 0], [0.015, 0], [0.045, 0.045], [0.038, 0.054], [0, 0.058]], 20).turn("z", -150).at(...ROSE),
).color(ZINC).rough(0.8).spin(-90).at(...grip).follow("RightHand");
const strand = (x: number, z: number, long: number, fall: number) => { // short and inside the rose, or long and fallen past the soil
  const one = tube([[0, long, 0], [0, long * 0.4, 0], [0, 0.012, 0], [0, 0, 0]], [0.002, 0.008, 0.013, 0.005], 6, { smooth: 2 });
  return [one.scale(0.35), one].map((s, down) => s.at(x, down ? -fall : -0.045, z).turn("z", TIP).at(...ROSE).spin(-90).at(...grip)) as [Shape, Shape];
};
const drops = Object.fromEntries([[-0.022, 0.004, 0.075, 0.25], [0.02, -0.006, 0.09, 0.27], [-0.004, 0.018, 0.065, 0.24], [0.006, -0.018, 0.08, 0.26]].map(([x, z, long, fall], k) => {
  const [a, b] = [strand(x!, z!, long!, fall!), strand(-z!, x!, long! * 0.7, fall! + 0.06)]; // two that fall together, one ahead
  return [`drop${k + 1}`, join(a[0], b[0]).morph("fall", join(a[1], b[1])).color("#a9d3dc").rough(0.7).follow("RightHand")];
}));

// ---------- he tips the can, squeezes his eyes shut under the water, and is proud of what stands up
const ease = (x: number) => { const s = Math.min(Math.max(x, 0), 1); return s * s * (3 - 2 * s); };
const falls = (from: number) => Object.fromEntries([0, 0.4, 0.8].flatMap((t) => [[from + t, {}], [from + t + 0.36, { fall: 1 }], [from + t + 0.361, {}]])); // under the soil it jumps back up
const watering = { loop: true, seconds: 6, look: { 0: [-0.4, 1.35, 0.5] as Point, 1.45: "ahead", 5.4: [-0.4, 1.35, 0.5] as Point },
  eyes: { 1.35: {}, 1.55: { blink: 1 }, 2.7: { blink: 1 }, 3: {}, 4.4: {}, 4.5: { blink: 1 }, 4.62: {} },
  brow: { 0: { lift: 1 }, 1.1: { lift: 1 }, 1.5: { squeeze: 1 }, 2.7: { squeeze: 1 }, 3.2: { lift: 0.6 }, 5: {}, 6: { lift: 1 } },
  beard: { 2.9: {}, 3.5: { smile: 1, laugh: 1 }, 5: { smile: 1, laugh: 1 }, 5.7: {} },
  ...Object.fromEntries([1, 2, 3, 4].map((k) => [`drop${k}`, falls(1.26 + 0.09 * k)])),
  sprout: { 0: { thirsty: 1 }, 2.7: { thirsty: 1 }, 3.05: { waking: 1 }, 3.45: {}, 4.9: {}, 5.4: { waking: 1 }, 6: { thirsty: 1 } },
  pose: (t: number) => {
    const wave = Math.sin(2 * Math.PI * t), pour = ease((t - 0.1) / 0.12) - ease((t - 0.42) / 0.12), proud = ease((t - 0.5) / 0.1) - ease((t - 0.86) / 0.12);
    const poses = { Hips: { move: [0.035 + 0.006 * wave, 0, 0] as Point, turn: [0, 4, 8] as Point }, Spine: { turn: [-2 - 3 * proud, 0, -7] as Point }, Chest: { turn: [-2, -4, -8 + 3 * pour] as Point },
      LeftShoulder: { turn: [0, 0, 12 * pour] as Point }, RightShoulder: { turn: [0, 0, -8 * pour] as Point } }; // shoulders up under the cold water
    const lean = (TIP * pour * Math.PI) / 180;
    return { ...poses, Head: { move: [0, -0.018 * pour, 0] as Point, turn: [-9 + 15 * pour - 4 * proud, -16 + 20 * proud, -4 + 9 * proud] as Point },
      ...reach(bones, "RightHand", [-0.33, 0.87 + 0.02 * pour, 0.12], { poses, palm: [-Math.sin(lean), -Math.cos(lean), 0], fingers: [0, 0, 1], bend: [-1, -0.3, -0.2] }),
      ...reach(bones, "LeftHand", [0.185, 0.5, 0.06], { poses, palm: [-1, 0, 0], fingers: [-0.2, -0.5, 1], bend: [1, 0, -0.3] }) };
  } };
export default moving({ ...finish({
  robe, belt, shoeL: shoe.turn("y", 14).at(0.12, 0, 0.19).follow("Root"), shoeR: shoe.turn("y", -30).at(-0.12, 0, 0.24).follow("Root"),
  sleeveL: sleeve, sleeveR: sleeve.flip().follow(["Chest", "RightUpperArm", "RightLowerArm"]), hands: join(handL, handR).color(SKIN).skin(),
  skull, eyes, brow, beard: join(beard, lip, mouth), pot, sprout, can }, 0.05), drops }, { bones, loose: "drops", clips: { water: watering } });
