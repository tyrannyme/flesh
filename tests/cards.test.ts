// Leaf cards: a twig drawn into a picture with gaps, on a light sheet. Run with `node --test tests/cards.test.ts`.

import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { ball, box, finish, join, material, mesh, paint, plate, rod, type Point, type Shape } from "../src/ts/index.ts";
import { check } from "../src/ts/check.ts";
import { glb } from "../src/ts/glb.ts";
import { COLOR, load, MATERIAL, NORMAL } from "../src/ts/kernel.ts";
import { pixelsOf } from "../src/ts/png.ts";
import { read } from "../src/ts/read.ts";
import { partsOf } from "../src/ts/script.ts";
import { materials } from "../src/ts/shape.ts";

if (process.env["FLESH_WASM"]) load(new Uint8Array(fs.readFileSync(process.env["FLESH_WASM"])));

const leaf = plate([[0, 0], [0.05, 0.14], [0, 0.32], [-0.05, 0.14]], 0.004).color("#5fa040").leaf();
const twig = join(rod([0, 0, 0], [0, 1, 0], 0.01).color("#7a6a40"), ...Array.from({ length: 8 }, (_, k) => leaf.lean(k % 2 ? 45 : -45).up(k * 0.12)));
const card = twig.card({ size: 256, faces: [2, 4] });
const madeOf = (s: Shape) => [...new Set(s.mesh.layers.find((l) => l.id === MATERIAL)!.data)].map((k) => materials[k]!);
const layer = (s: Shape, id: number) => s.mesh.layers.find((l) => l.id === id)!.data;
const parsed = (bytes: Uint8Array) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + view.getUint32(12, true)))) as { images: unknown[]; materials: { name: string; alphaMode?: string; doubleSided?: boolean }[] };
};

test("every copy of a card shares its one picture, in a finished file too, and the rest keeps its own", () => {
  const model = (count: number) => finish({ tree: join(rod([0, 0, 0], [0, 2, 0], 0.1).color("#80604a").bark(), card.front(0.2).around(count)).up(0) }, 0.3, { size: 256 });
  const [few, many] = [2, 40].map((n) => glb("m", partsOf(model(n), "m")).bytes) as [Uint8Array, Uint8Array];
  assert.equal(parsed(many).images.length, parsed(few).images.length);
  const cut = parsed(many).materials.filter((m) => m.alphaMode === "MASK");
  assert.deepEqual(cut.map((m) => [m.name, m.doubleSided]), [["CatKit cards: leaves", true]]);
  assert.equal(madeOf(model(2).tree).find((m) => m.cut)!.image, madeOf(card)[0]!.image);
  assert.ok(Buffer.from(many).equals(Buffer.from(glb("m", partsOf(model(40), "m")).bytes)), "the same bytes twice");
  const painted = paint({ card, post: box(1, 1, 1) }, () => "#ff0000", 64);
  assert.equal(madeOf(painted.card)[0]!.image, madeOf(card)[0]!.image);
  assert.ok(check(read(many)).parts[0]!.triangles > 40 * 16);
});

test("a card's leaves neither dissolve nor change colour in the smaller pictures a game makes", () => {
  let { width, height, each, data } = pixelsOf(madeOf(card)[0]!.image!.png);
  assert.equal(each, 4);
  let now = Float64Array.from(data);
  const look = () => {
    let shown = 0;
    const sum = [0, 0, 0];
    for (let p = 0; p < width * height; p++) if (now[p * 4 + 3]! >= 127.5) { shown++; for (const q of [0, 1, 2]) sum[q]! += now[p * 4 + q]!; }
    return { shown: shown / width / height, ink: sum.map((x) => x / shown) };
  };
  const first = look();
  assert.ok(first.shown > 0.1 && first.shown < 0.9);
  for (let level = 0; level < 4; level++) {
    const half = new Float64Array(width * height);
    for (let y = 0; y < height / 2; y++) for (let x = 0; x < width / 2; x++) for (let q = 0; q < 4; q++)
      half[(y * (width / 2) + x) * 4 + q] = [0, 1, width, width + 1].reduce((s, d) => s + now[(2 * y * width + 2 * x + d) * 4 + q]!, 0) / 4;
    [now, width, height] = [half, width / 2, height / 2];
    const l = look();
    assert.ok(Math.abs(l.shown - first.shown) < 0.08, `level ${level + 1} shows ${l.shown}, not ${first.shown}`);
    l.ink.forEach((x, q) => assert.ok(Math.abs(x - first.ink[q]!) < 8, `level ${level + 1}: ${l.ink} is not ${first.ink}`));
  }
});

test("what shows from one side only keeps its side when it takes the light of a form", () => {
  const points: Point[] = [[-0.2, 0, 0], [0.2, 0, 0], [0, 1, 0]];
  const blade = join(mesh(points, [[0, 1, 2]]), mesh(points, [[1, 0, 2]]));
  const lit = blade.lit(ball(2).down(1.4));
  assert.deepEqual([...lit.mesh.corners], [...blade.mesh.corners]);
  const ways = layer(lit, NORMAL);
  for (let c = 0; c < 6; c++) assert.ok(ways[c * 3 + 1]! > 0.9);
  // Of a material with two sides, both turn to the light.
  const both = blade.of(material("leaf", "#4a7a3a", { double: true })).lit(ball(2).down(1.4));
  assert.notDeepEqual([...both.mesh.corners], [...blade.mesh.corners]);
});

test("a card goes along a line, and takes the light and the shade of its crown", () => {
  const hung = card.along([[0, 2, 0], [0, 2, 1], [0, 1, 1]]);
  assert.ok(Math.abs(hung.bounds.low[1] - 1) < 0.1 && hung.bounds.high[2] > 0.95 && hung.bounds.low[2] > -0.1);
  assert.throws(() => card.along([[0, 0, 0], [0, 0, 0]]), /same place twice/);
  const crown = join(card.front(0.1).around(8), card.front(0.8).around(8)).lit(ball(1).up(0.5));
  const ways = layer(crown, NORMAL);
  crown.mesh.corners.forEach((p, c) => {
    const [x, y, z] = crown.points[p]!;
    // The back of a sheet shows the other side of its normal, so its winding looks the same way.
    if (Math.hypot(x, y - 0.5, z) > 0.4) assert.ok(ways[c * 3]! * x + ways[c * 3 + 1]! * (y - 0.5) + ways[c * 3 + 2]! * z > 0);
  });
  const done = finish({ crown }, 0).crown;
  const shade = [0, 0], count = [0, 0];
  done.mesh.corners.forEach((p, c) => {
    const [x, , z] = done.points[p]!;
    const out = Math.hypot(x, z) > 0.6 ? 1 : 0;
    shade[out]! += layer(done, COLOR)[c * 4 + 1]!;
    count[out]! += 1;
  });
  assert.ok(shade[0]! / count[0]! < (shade[1]! / count[1]!) * 0.95, "it is darker inside");
});

test("what can't be a card is refused, and what will look wrong is told", () => {
  assert.throws(() => card.card(), /already/);
  assert.throws(() => twig.spin(90).card(), /on edge.*spin\(90\)/);
  assert.throws(() => box(1, 1, 0.1).card(), /no gaps/);
  assert.throws(() => rod([-1, -1, 0], [1, 1, 0], 0.002).card(), /next to nothing/);
  assert.throws(() => ball(1).glass(0.5).card(), /glass/);
  assert.throws(() => card.paint(() => "#ff0000", 64), /before \.card\(\)/);
  const said = (s: Shape) => check(partsOf({ s }, "m")).notes.join("\n");
  assert.match(said(card.scale(4)), /only a line when seen from the side/);
  assert.match(said(twig.card({ size: 128 }).scale(4)), /coarse/);
  assert.match(said(card.front(0.3).around(16)), /\.lit\(\)/);
  assert.doesNotMatch(said(card.front(0.3).around(16).lit()), /card/);
});
