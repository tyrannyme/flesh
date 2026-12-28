import assert from "node:assert/strict";
import test from "node:test";
import { check } from "../src/ts/check.ts";
import { box, material, socket } from "../src/ts/index.ts";
import { partsOf } from "../src/ts/script.ts";
import { png } from "../src/ts/png.ts";

const notes = (model: object) => check(partsOf(model, "model")).notes;
const base = box(1, 1, 1).stand();

test("socket names start with a letter after socket_ and put the side last", () => {
  const spot = socket([0, 1, 0]);
  for (const name of ["socket", "Socket_lamp", "socket_1", "socket_L_steam", "socket_Steam", "socket_a__b", "socket_a_F", "socket_a_"])
    assert.match(notes({ base, mount: { [name]: spot } }).join(), /mount\.socket.*socket_steam_L/i, name);
  for (const name of ["socket_lamp", "socket_light_1", "socket_steam_L", "socket_nozzle2_BR", "socket_grip_1_FL", "socket_curve_in", "sockets", "grip"])
    assert.deepEqual(notes({ base, [name]: spot.follow("base") }), [], name);
});

test("a socket name belongs to the whole kit, including empty groups and carried places", () => {
  const model = {
    left: { post: base.left(2), socket_hook: socket([-2, 1, 0]).follow("left.post") },
    right: { post: base.right(2), socket_hook: socket([2, 1, 0]) },
  };
  assert.match(notes(model).join(), /right.socket_hook.*left.post.socket_hook.*socket_hook_1/);
  assert.match(notes({ base, socket_hook: {}, other: { socket_hook: socket([0, 1, 0]) } }).join(), /other.socket_hook repeats/);
  assert.match(notes({ socket_hook: base }).join(), /empty place.*holder/);
});

test("a card needs both sides and a picture with holes, and a cutout must not blend like glass", () => {
  const board = base.paint(() => "#fff", 64);
  const card = (alpha: number[], double = true, glass = 0, name = "CatKit cards: fern") => {
    const rgb = Uint8Array.from(alpha.flatMap((a) => [255, 255, 255, a]));
    const image = { name: "fern", png: png({ width: alpha.length, height: 1, rgb }) };
    return material(name, "#fff", { image, cut: !glass, double, glass });
  };
  const said = (...args: Parameters<typeof card>) => notes({ frond: board.of(card(...args)) }).filter((s) => s.includes("frond"));
  assert.match(said([0, 255], false).join(), /fern.*frond.*double: true/);
  assert.match(said([0, 127]).join(), /fern.*frond.*invisible.*opaque/);
  assert.match(said([128, 255]).join(), /fern.*frond.*no holes.*clear/);
  assert.match(said([0, 255], true, 0.05).join(), /fern.*frond.*glass.*cut: true/);
  assert.match(notes({ frond: base.of(card([0, 255])) }).join(), /frond.*no UVs.*fern/);
  assert.ok(!said([0, 255]).some((s) => /invisible|no holes|glass|vanishes|no UVs/.test(s)));
  assert.deepEqual(said([0, 255], false, 0.6, "pane"), []);
  assert.deepEqual(said([255], false, 0, "patch").filter((s) => /no holes|vanishes/.test(s)), []);
});
