# How it works

```
script.ts ── src/ts (the words) ── numbers ── flesh.wasm (Blood)
                                                 ├─ geometry
                                                 ├─ GLB
                                                 └─ pictures
```

- **`src/kernel`, in Blood:** geometry, export and pictures. It keeps no state and reads no files. A request is an operation with a block of floats
  and a block of integers, and so is the reply. That is one format to test, to fuzz and to repeat.
- **`src/ts`, in TypeScript:** the words, their types and their errors. No geometry.

A shape is a value: every method gives a new one. Names come from the object a script exports. There is no scene, no selection and no active object.

## File interchange

The `flesh/fbx` entry reads and writes scene records in memory. It keeps FBX coordinates, pivots, bind matrices and
animation curves separate from the mesh operations. It loads only when requested. The transform maths and polygon
projection use a subset of three.js with Earcut. Their versions and licences are in [NOTICE.txt](../src/ts/fbx/NOTICE.txt).
After updating three.js, check its copy of Earcut and run `node tools/fbx-math.ts` with Bun 1.5 installed.
The generated module uses the same trigonometry as scripts. The installed command needs only Node.

For MagicaVoxel, the script keeps each grid’s paint commands with its coordinates. The kernel replays them
to recover the interior, turns the cells from Y up to Z up and packs the grids with one palette. It follows
the [VOX format](https://github.com/ephtracy/voxel-model/blob/master/MagicaVoxel-file-format-vox.txt)
and [scene graph extension](https://github.com/ephtracy/voxel-model/blob/master/MagicaVoxel-file-format-vox-extension.txt).
The [ogt_vox notes on pivots](https://github.com/jpaver/opengametools/blob/master/src/ogt_vox.h) explain how grids with odd side lengths sit in a scene.

## The mesh

Flat arrays: positions, where each face starts, and a vertex for each corner of a face. Faces may have any number of sides. Everything else is a
layer on vertices, edges, faces or corners: colour, UV, crease, material, weights. Every operation returns where each vertex and face came from, and
layers follow that. This is how a colour survives a boolean.

## Same script, same bytes

A script runs with `Math.random`, dates and timers replaced by errors that name `random(seed)`, and with the kernel's own sine, cosine and the rest, for a
JavaScript engine may change its own. The kernel also packs every PNG itself, because each program that runs JavaScript may bring another zlib. CI builds
the examples on Linux, macOS and Windows and compares the files.

Another version of Flesh may give other bytes. `flesh --version` says which one you have.

## Why WebAssembly

The same Blood code, best of seven runs, on a busy desktop:

| | Native | WebAssembly |
| --- | ---: | ---: |
| normals of a million vertices | 15.1 ms | 20.2 ms |
| a million hash inserts | 18.7 ms | 26.8 ms |
| sorting a million numbers | 102 ms | 119 ms |

A native library is 1.2 to 1.4 times as fast. WebAssembly is one file for every system, with nothing to sign or build for each, and its arithmetic
is exact to the bit everywhere.

## How it is tested

Booleans and bevels are what modeling programs are known to break on. `src/fuzz` makes up solids, cuts and rounds them, and judges what comes out:
closed in, closed out, the right volume, nothing crossing itself, and no point outside the shape it was. In December 2026 a million random booleans and two million random
bevels ran without a failure. Eight more operations have random cases of their own.

What a script may ask is checked too: numbers that are none, shapes far from the origin, holes and repeated points get a right answer or a refusal.

## Finding nearby pieces

A kit uses a tree of boxes to find gaps. Each branch splits along its longest side. In the kernel the faces of a piece are in
Morton order. A ray skips a whole branch at a miss, by jumping to the first box past it. Branches for rays split where the Morton
prefix changes, keeping nearby faces together. Searches that report pairs keep their original splits and order.

## Checking movement

Within a run, a rigid part with the same transform keeps its shape. A pose with the same corners and coordinates keeps its checks.
The times still count for steps, slides and flicker. To check support at a new pose, Flesh tries the triangle pairs that held the last
one together. Every pair must still touch and each connected group must reach the ground. Otherwise the full search runs again.

A part lists the bones it follows. When two surfaces meet, these lists tell whether one can be clothing on the other. When a wall
cuts a piece, only its points and edges need tracing. Only crossings that occur need records. Flesh reads them in part and bone
order, with the first moment winning a tie.

## Pictures

Each view lists only the materials on its faces. Shared textures are numbered in order of first use. A finish gathers nearby samples
in groups of four and keeps the order of the sums. In a console picture a block gets one colour and one step of dither.

They are drawn on the processor, in the kernel, so no graphics card, browser or display is needed: a rasterizer with shadow maps, soft light from
the sky, and the textures of the model. Four sides of a finished model take 30 to 100 ms of processor time.

## Where each algorithm comes from

Blender is under the GPL. Flesh uses what it does when it runs and its public documentation, never its source.

| Operation | Source |
| --- | --- |
| Face normals | Newell's method |
| Vertex normals | angle weighting: Thürmer and Wüthrich, 1998 |
| Triangulation | ear clipping, flipped toward Delaunay |
| Boolean | exact arrangement and winding numbers: Zhou, Grinspun, Zorin and Jacobson, 2016; exact signs after Shewchuk, 1997, and Attene, 2020; box tree in the order of Morton, 1966; convex parts found after Van Heijenoort, 1952 |
| Bevel | our own: offset lines meet per face, corner patches between them |
| Subdivision | Catmull and Clark, 1978; where the points end up: Halstead, Kass and DeRose, 1993; sharp edges: DeRose, Kass and Truong, 1998 |
| Remesh | a distance field, then surface nets: Gibson, 1998; a point for each sheet in a cell: Nielson, 2004; no edge with four faces: Wenger, 2013 |
| Blend | distance to each shape in a narrow band, its side by the normals of what is nearest: Bærentzen and Aanæs, 2005; facets bent by their normals: Vlachos and others, 2001; between shapes, the ball that rolls along both, in the spirit of Hart, 1996, and Gourmel and others, 2013; edges found as in dual contouring: Ju and others, 2002; triangles made even: Botsch and Kobbelt, 2004, by the bend: Dunyach and others, 2013; seams smoothed without shrinking: Taubin, 1995 |
| Simplify | quadric error: Garland and Heckbert, 1997 |
| Unwrap | least squares conformal maps: Lévy and others, 2002 |
| Edges and hollows, for wear | the integral measure of curvature: Pottmann and others, 2009 |
| Smooth lines | Catmull and Rom, 1974, with the spacing of Yuksel and others, 2011 |
| Rays, nearest points | bounding volume hierarchy; Möller and Trumbore, 1997 |
| Pictures | shadow maps: Williams, 1978; ambient occlusion from the depth buffer |
| Loose piles | a vertical sweep for first contact, then pattern search after Hooke and Jeeves, 1961, to lower the centre of mass |
| Weights on a finished mesh | surface heat after Baran and Popović, 2007, with diffusion along edges |
| Lines around a shape | the inverted hull: Akenine-Möller and others, Real-Time Rendering, 2018 |
| Flat tones | light by a threshold: Lake and others, 2000 |
| Files | the glTF 2.0 and PNG specifications; smaller PNGs by near lossless rounding: Weinberger, Seroussi and Sapiro, 2000 |
