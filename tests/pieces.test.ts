import test from "node:test";
import assert from "node:assert/strict";
import { ball, box, join, mesh, material, lathe } from "../src/ts/index.ts";
import { UV } from "../src/ts/kernel.ts";

test("one loose piece across an exact seam, in first-face order, including open faces", () => {
  const tri = mesh([[0,0,0], [1,0,0], [0,1,0]], [[0,1,2]]);
  const other = mesh([[0,1,0], [1,0,0], [1,1,0]], [[0,1,2]]);
  const a = join(tri, box(1,1,1).left(3), other).at(0,2,0);
  assert.deepEqual(a.pieces().map(({number,center,size,faces}) => [number,center,size,faces]),
    [[1,[.5,2.5,0],[1,1,0],2], [2,[-3,2,0],[1,1,1],6]]);
  assert.equal(a.piece(1).points.length, 6);
  assert.deepEqual(a.withoutPiece(1).origin, a.origin);
  assert.deepEqual(a.withPiece(1, tri.right(4)).piece(2).middle, [-3,2,0]);
  assert.throws(() => a.piece(0), /1 to 2/);
  assert.throws(() => tri.withoutPiece(1), /only one/);
  assert.equal(join(tri, other.up(1e-7)).pieces().length, 2);
});

test("open face filters retain the pivot, UVs, materials and bone and morph layers", () => {
  const painted = box(1,1,1).of(material("canvas", "#eef")).uv(([x,y]) => [x+.5,y+.5])
    .follow("arm").morph("rise", ([x,y,z]) => [x,y+.04,z]).up(3);
  const side = painted.keepFaces(([,y]) => y > 3);
  assert.deepEqual(side.mesh, painted.cutFaces(([,y]) => y <= 3).mesh);
  assert.equal(side.measure().openEdges, 4);
  assert.deepEqual(side.origin, painted.origin);
  assert.equal(side.materials[0]!.name, "canvas");
  assert.equal(side.mesh.layers.find(l => l.id === UV)!.data.length, 8);
  assert.equal(side.mesh.layers.length, painted.mesh.layers.length);
  assert.throws(() => painted.cutFaces(() => true), /no faces/);
});

test("a disc isolates one arm, keeps a hole elsewhere and interpolates both skin and UVs", () => {
  const arm = box(2,.4,.4).uv(([x,y]) => [x+.5,y+.5]).follow(([x]) => ({ tip: (x+1)/2 }));
  const loose = box(1,1,1).up(2).cutFaces(([,y]) => y > 2);
  const { rest, part } = join(arm, loose).section([.2,0,0], [1,0,0], .4);
  assert.deepEqual(part.origin, [.2,0,0]);
  assert.equal(part.measure().openEdges, 0);
  assert.equal(rest.measure().openEdges, 4);
  assert.equal(rest.pieces().length, 2);
  assert.ok(Math.abs(part.measure().volume! - .128) < 1e-8);
  const skin = part.mesh.layers.find(l => l.on === 0)!;
  for (const [v, [x]] of part.points.entries()) assert.ok(Math.abs(skin.data[v]! - (x+1)/2) < 1e-9);
  const uv = part.mesh.layers.find(l => l.id === UV)!.data;
  assert.ok(uv.some(u => Math.abs(u - .7) < 1e-9));
  assert.throws(() => arm.section([0,0,0], [1,0,0], .1), /disc/);
  assert.throws(() => arm.cutFaces(([,y]) => y > 0).section([0,0,0], [1,0,0], .5), /rim/);
  assert.throws(() => join(arm,loose).section([0,0,0],[1,0,0],5), /disc|rim/);
});

test("a cut on an original ring and one at an angle both close without changing volume", () => {
  const band = box(1,1,1).up(1);
  for (const axis of [[1,.51,.05],[0,1,0]] as const) {
    const { rest, part } = band.section([0,1,0], axis, 1);
    for (const half of [rest,part]) assert.ok(Math.abs(half.measure().volume! - .5) < 1e-10);
  }
  const ring = lathe([[.5,-1],[.5,0],[.5,1]], 16);
  const { rest, part } = ring.section([0,0,0],[0,1,0],1);
  assert.equal(part.measure().openEdges + rest.measure().openEdges, 0);
});

test("an open plane cut mirrors back to one welded skin with its atlas", () => {
  const half = box(2,1,1).right(.15).uv(([x,y]) => [x,y]).trim([0,0,0], [1,0,0]);
  assert.ok(half.measure().openEdges > 0);
  const pair = half.mirror();
  const whole = pair.weld();
  assert.equal(whole.measure().openEdges, 0);
  assert.equal(whole.measure().pieces, 1);
  assert.deepEqual(whole.mesh.layers.find(l=>l.id===UV), pair.mesh.layers.find(l=>l.id===UV));
  assert.throws(() => join(half.follow("x"), half.flip().follow("y")).weld(), /skin/);
  assert.throws(() => join(half,half).weld(), /overlaps/);
});

test("a textured round skin welds exactly on the mirror plane", () => {
  const globe = ball(1, 22).uv(([x,y]) => [x,y]);
  const whole = globe.trim([0,0,0],[1,0,0]).mirror("x").weld();
  assert.equal(whole.measure().openEdges, 0);
  assert.equal(whole.measure().pieces, 1);
});
