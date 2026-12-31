import assert from "node:assert/strict";
import { test } from "node:test";
import zlib from "node:zlib";
import { pixelsOf, png, thin, unpng } from "../src/ts/png.ts";
import { random } from "../src/ts/index.ts";

const wide = 13;
const high = 11;

/** A PNG by another hand: each row differs from what is around it in the next of the five ways. */
function theirs(kind: number, depth: number, line: Uint8Array[], step: number, more: [string, Uint8Array][] = [], adam?: { width: number; height: number; rows: number[] }): Uint8Array {
  const guess = [() => 0, (a: number) => a, (_: number, b: number) => b, (a: number, b: number) => (a + b) >> 1, (a: number, b: number, c: number) => {
    const p = a + b - c;
    const [x, y, z] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
    return x <= y && x <= z ? a : y <= z ? b : c;
  }];
  const raw = adam ? Buffer.from(adam.rows) : Buffer.concat(line.map((row, y) => Buffer.from([y % 5, ...row.map((v, x) => v - guess[y % 5]!(row[x - step] ?? 0, line[y - 1]?.[x] ?? 0, line[y - 1]?.[x - step] ?? 0))])));
  const head = Buffer.alloc(13);
  head.writeUInt32BE(adam?.width ?? wide, 0);
  head.writeUInt32BE(adam?.height ?? line.length, 4);
  head.set([depth, kind, 0, 0, adam ? 1 : 0], 8);
  const packed = zlib.deflateSync(raw, { level: 9 });
  const chunks: [string, Uint8Array][] = [["IHDR", head], ...more, ["IDAT", packed.subarray(0, 20)], ["IDAT", packed.subarray(20)], ["IEND", Buffer.alloc(0)]];
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ...chunks.map(([name, data]) => {
    const body = Buffer.concat([Buffer.from(name), data]);
    const ends = Buffer.alloc(8);
    ends.writeUInt32BE(data.length, 0);
    ends.writeUInt32BE(zlib.crc32(body), 4);
    return Buffer.concat([ends.subarray(0, 4), body, ends.subarray(4)]);
  })]);
}

test("a PNG of every kind that is read gives its own pixels", () => {
  const next = random(5);
  for (const [kind, parts] of [[0, 1], [2, 3], [3, 1], [4, 2], [6, 4]] as const)
    for (const depth of kind === 3 ? [8] : [8, 16]) {
      const step = (parts * depth) / 8;
      const lines = Array.from({ length: high }, () => Uint8Array.from({ length: wide * step }, () => (kind === 3 ? Math.floor(next() * 3) : next() < 0.5 ? 7 : next() * 256)));
      const colours = [10, 20, 30, 40, 50, 60, 70, 80, 90];
      const got = unpng(theirs(kind, depth, lines, step, kind === 3 ? [["PLTE", Uint8Array.from(colours)], ["tRNS", Uint8Array.of(0, 128)]] : []));
      const want = lines.flatMap((row) => Array.from({ length: wide }, (_, x) => {
        const at = (k: number) => row[x * step + (k * depth) / 8]!;
        if (kind === 3) return [...colours.slice(at(0) * 3, at(0) * 3 + 3), [0, 128, 255][at(0)]!];
        return kind === 0 || kind === 4 ? [at(0), at(0), at(0), kind ? at(1) : 255] : [at(0), at(1), at(2), kind === 6 ? at(3) : 255];
      }).flat());
      assert.deepEqual([...got.rgba], want, `kind ${kind}, ${depth} bits`);
    }
});

test("PNG passes skip empty rows and restart the filter above packed pixels", () => {
  // A three by three grey ramp. Passes 2 and 3 miss it entirely.
  const ramp = theirs(0, 4, [], 1, [["tRNS", Uint8Array.of(0, 3)]], {
    width: 3, height: 3, rows: [0, 0x00, 2, 0x20, 0, 0x68, 0, 0x10, 2, 0x60, 2, 0x34, 0x50],
  });
  const want = Array.from({ length: 9 }, (_, k) => [k * 17, k * 17, k * 17, k === 3 ? 0 : 255]).flat();
  assert.deepEqual([...unpng(ramp).rgba], want);
  const bits = theirs(3, 1, [Uint8Array.of(0x55, 0x50)], 1, [["PLTE", Uint8Array.of(0, 0, 0, 20, 30, 40)], ["tRNS", Uint8Array.of(0)]]);
  assert.deepEqual([...unpng(bits).rgba], Array.from({ length: wide }, (_, x) => x % 2 ? [20, 30, 40, 255] : [0, 0, 0, 0]).flat());
  const rgb = theirs(2, 8, [new Uint8Array(wide * 3)], 3, [["tRNS", new Uint8Array(6)]]);
  assert.ok(unpng(rgb).rgba.every((v) => v === 0));
});

test("another reader finds in our PNG what went in, and a damaged one is refused", () => {
  const next = random(9);
  for (const each of [3, 4]) {
    const rgb = Uint8Array.from({ length: wide * high * each }, (_, k) => (k % 7) * 30 + next() * 9);
    const file = png({ width: wide, height: high, rgb });
    const long = Buffer.from(file).readUInt32BE(33);
    const raw = zlib.inflateSync(file.subarray(41, 41 + long));
    assert.equal(Buffer.from(file).readUInt32BE(41 + long), zlib.crc32(file.subarray(37, 41 + long)));
    assert.equal(raw.length, (wide * each + 1) * high);
    const read = unpng(file.slice());
    assert.deepEqual([...read.rgba], Array.from({ length: wide * high }, (_, k) => [...rgb.subarray(k * each, k * each + 3), each === 4 ? rgb[k * each + 3]! : 255]).flat());
    const torn = file.slice();
    torn[60]! ^= 255;
    assert.throws(() => unpng(torn), /damaged/);
    assert.throws(() => unpng(file.slice(0, 80)), /damaged/);
  }
  assert.throws(() => unpng(Uint8Array.from({ length: 50 })), /not a PNG/);
});

test("a picture from elsewhere is unpacked once, however often its pixels are asked for", () => {
  const file = png({ width: 2, height: 1, rgb: Uint8Array.of(1, 2, 3, 4, 5, 6) }).slice();
  assert.equal(pixelsOf(file).data, pixelsOf(file).data);
  assert.deepEqual([...pixelsOf(file).data], [1, 2, 3, 255, 4, 5, 6, 255]);
});

test("the small copy that comes with a stored picture is that picture, each pixel the mean of those it stands for", () => {
  const next = random(8);
  const rgb = Uint8Array.from({ length: 1024 * 1024 * 3 }, () => next() * 256);
  const file = thin(1024, 0, new Uint8Array(1024 * 1024).fill(1), rgb);
  const [all, small] = [pixelsOf(file), pixelsOf(file, 600)];
  assert.deepEqual([all.width, small.width, pixelsOf(file, 400).width], [1024, 512, 512]);
  for (const [x, y] of [[0, 0], [511, 0], [200, 311], [511, 511]] as const)
    for (const c of [0, 1, 2]) {
      const sum = [0, 1, 1024, 1025].reduce((n, k) => n + all.data[((y * 2 * 1024 + x * 2 + k) * 3) + c]!, 0);
      assert.ok(Math.abs(small.data[(y * 512 + x) * 3 + c]! - sum / 4) <= 0.5, `${x},${y}`);
    }
});
