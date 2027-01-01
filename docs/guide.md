# Making models with flesh

Each block below is a TypeScript file. Run it, look at the picture, change it.

```ts
import { box, finish, rod } from "flesh";

const seat = box(0.46, 0.05, 0.44).round(0.018).up(0.45).color("#8f5f3a").wood();
const legs = rod(0.445, 0.022).taper(1.4).under(seat, 0.02).corners(0.36, 0.34).color("#5d3c26").wood();
const back = box(0.46, 0.46, 0.04).round(0.018).tilt(-8).on(seat, 0.01).back(0.22).color("#8f5f3a").wood();

export default finish({ seat, legs, back }, 0.4);
```

`flesh chair.ts` writes `chair.glb` and `chair.png`: the model from the front and a little to one side, from the right, from
the back and from above. It prints the size of the model and of every part, a line starting with `!` for what looks like a mistake, and one with `?` for what would make it better. **Open the picture
every time.**

Mend each `!` unless it is meant. Even a sound model needs a look.

`flesh chair.ts --close seat` fills `chair-close.png` with the seat. Or give x, y, z and metres across, as in `--close 0.2,0.5,0,0.3`.
Repeat `--close` for more views. `--only legs,seat` isolates those parts. `--from front,left,30` picks the views.
`--triangles` draws the extra picture in grey clay with a line around every triangle, to see where they are spent.

Use `flesh chair.ts --wireframe faces` for polygon borders, or `--wireframe hard` for just the sharp edges and open borders.
These write `chair-faces.png` or `chair-hard.png`. Both work with `--at`, `--from` and `--close`.

In the renderer, `picture(parts, { size: 512, wireframe: "faces" })` shows the edges of each polygon, leaving out the
diagonals added to draw it. A GLB has only triangles, so `"faces"` and `"triangles"` give the same picture there.
Use `"hard"` for open borders, marked sharp edges and edges where the shading normals split. All three draw only visible
edges on grey clay. `triangles: true` still means `wireframe: "triangles"`.
For a strip of poses, use `moments(poses, undefined, 512, { wireframe: "hard" })`.

## How it thinks

- Metres. Y is up, the front faces +Z, and +X is on the right in the front view. The model stands on y = 0.
- Shapes start at the origin. Shapes made from your own points stand where those points are.
- Each method returns a new shape. Keep its result, as in `const left = leg.left(0.1)`.
- Give each part a name, nesting groups as in `{ arm: { hand, sleeve } }`. Separate what a game moves, hides or swaps.
- A part turns around its origin, which travels with it. For a box this is its middle. The build prints where each part turns.
  Set a lid's hinge with `.pivot(x, y, z)`. To turn a part in the script, write `join(sleeve, hand).turn("z", 25, shoulder)`.
- The same script gives the same file. Use `const chance = random(7)` in place of `Math.random`.
  `chance()` gives numbers from 0 to 1, `chance(-20, 20)` from -20 to 20.

## Shapes

| Write | Get |
| --- | --- |
| `box(width, height, depth)` | a box |
| `ball(radius, sides?)` | a round ball. `.scale(1, 0.6, 1)` flattens it |
| `drum(radius, height, sides?)` | an upright cylinder. 6 sides make a nut, 4 a post |
| `cone(radius, height, top?, sides?)` | a cone, or a bucket with a `top` radius |
| `rod(length, radius, sides?)` | an upright bar |
| `rod(from, to, radius, sides?)` | a bar between two points |
| `ring(radius, thick, sides?)` | a ring lying flat. `radius` goes to the middle of the bar, and `thick` is all the way across it, twice what a `rod` or `tube` takes. `.tilt(90)` stands it up |
| `tube(points, radius, sides?, { smooth, closed, up, outline, folds, hollow })` | a tube along points. `{ smooth: true }` curves it through them, so a few points are enough. `radius` may be a list, to swell and thin, spread evenly from one end to the other if it has three or more: horns, tails, handles, hair. `[[0.04, 0.01]]`, a list with one pair of `[across, up]` in it, makes it flat all along: straps, leaves. `up: [x, y, z]` says which way its flat side looks. An `outline` of `[x, y]` points makes a rail or a moulding. `[across, above, below]` lets it hang, as a wide sleeve does. The ends are closed and flat: let the last radius run small for a soft tip, or open the last one with `hollow: 0.012`, a wall that thick |
| `eye(radius, { iris, lid, size, pupil, open, lean, look, apart })` | an eye facing +Z. Sink it halfway into the face. Give `lid` the skin colour for lids and a `blink` morph. `apart: 0.12` makes the pair. `open` is 1 startled, 0.7 awake, 0.4 sleepy; `lean` above 0 stern, below 0 worried |
| `human({ tall: 1.72, sex, age, face, build })` | a grown person to dress. See A grown person |
| `hair(head, { style, over, length, bangs, parting, color, … })` | a head of hair in solid locks on any closed shape that looks to +Z: `"long"`, `"bob"`, `"short"` or `"ponytail"`. `over: body` lets it fall over the shoulders. See Figures |
| `lock([[x, y, z], …], { wide, thick, up, ridges, taper, color })` | one lock of hair along points, from the root to a pointed tip. `up` is the way its flat side looks, or the shape it lies on |
| `hand(bones, "LeftHand", { pose })`, `hand(size, { pose })` | a hand in one skin, right side and right way round: `"open"`, `"relaxed"`, `"fist"`, `"point"`, or `{ hold: radius }` around a staff. See Figures |
| `lathe([[radius, height], …], sides?, colors?)` | a profile turned around: bottles, cups, wheels, bells, lamps. Start at the bottom and go up the outside. Come back down inside for a hollow one, and end where you began for a ring with a hole through it, such as a tyre |
| `plate([[x, y], …], depth)` | a flat outline seen from the front, with depth: blades, signs, gears, brackets |
| `star(points, radius, inner, depth)` | a star seen from the front |
| `text("BREAD", height, depth, { font, spacing, steps })` | letters to read from the front, in a chunky face, or in your own `.ttf`. `height` is that of a capital |
| `loft([ring, ring, …], { open, closed, colors })` | a skin over rings of points with the same count: hulls, bodies, anything whose cross-section changes |
| `rock(radius, split?)` | a ball of even triangles. `.move()` its points for stones and gems |
| `mesh(points, faces)` | your own. Faces list their points counter-clockwise from outside |

`folds: { count: 9, depth: [0, 0.2] }` in a `tube` or `loft` presses folds in along it, here from none at its start to a fifth of the radius at its
end: a skirt, a robe, a curtain. `sharp: true` leaves creases between round locks, for hair and beards, and `wind: [0, 10, -8]` lets them sway, in degrees.

For a `loft`, build every ring with the same function. Point 5 of one ring should lie next to point 5 of the next,
or the skin twists. By default the ends are capped and either winding works. `{ closed: true }` joins the last
ring to the first, as on a tyre.

With `{ open: true }` the ends are left open and the order of points sets which way the skin faces. For a sleeve,
look from the last ring toward the first and list the points of each ring counter-clockwise. If the outside is
invisible, reverse every ring with `loft(rings.map(r => r.toReversed()), { open: true })`. To show both sides,
use a material such as `material("canvas", "#c9b48a", { double: true })`.

```ts
import { curve, loft, type Point } from "flesh";

const rib = (z: number, wide: number, keel: number, side: number): Point[] =>
  curve([[-wide, side, z], [-wide * 0.7, keel + 0.1, z], [0, keel, z], [wide * 0.7, keel + 0.1, z], [wide, side, z]], 3);
const hull = loft([ // a boat, solid
  rib(-1, 0.28, 0.06, 0.5), rib(-0.5, 0.38, 0, 0.45), rib(0, 0.4, 0, 0.44),
  rib(0.5, 0.31, 0.02, 0.48), rib(0.85, 0.15, 0.1, 0.56), rib(1.05, 0.02, 0.24, 0.64),
]);
export default { hull };
```

`mirrored([[x, y], …])` turns the right half of an outline, from the bottom up, into the whole one. `curve(points, steps?)` gives a
smooth line through a few points, for the outline of a `plate`, a `lathe` or a `loft`.

### FBX

`flesh convert chair.glb chair.fbx` makes a binary FBX 7.4. `flesh convert chair.fbx chair.glb` makes a GLB.
Give the result a new name. The command keeps embedded pictures and lists missing ones and known losses.
It never opens picture paths from a model. Use a host program to supply external pictures.
For Unreal, write one file per take with linear vertex colours, as in
`flesh convert bird.glb fly.fbx --clip fly --linear-colors`. In a script use
`writeFbx(glb, { clip: "fly", vertexColors: "linear" })`.

In a file script, `import { readFbx, writeFbx } from "flesh/fbx"`. Use `model(readFbx(input).bytes)` for the shapes
of an FBX and `writeFbx(glb).bytes` for an FBX from a finished GLB. Keep the original until you have checked the
pictures and clips in the receiving program. See [reading FBX](fbx-read.md) and [writing FBX](fbx-write.md) for
the picture callbacks, units, animation and limits.

### Parts from a finished model

For a Blender project, use the GLB beside the `.blend` file. If you have only the project, open it in Blender once
and export glTF 2.0 with **Format** set to **glTF Binary (.glb)**. Keep the project for later edits.

```ts
import { readFileSync } from "node:fs";
import { model, moving } from "flesh";
const cart = model(readFileSync(new URL("./cart.glb", import.meta.url)));
export default moving(cart, {
  parts: { wheel: cart.wheel!.scale(1.1) },
  clips: { spin: { wheel: { 0: {}, 1: { turn: [360, 0, 0] } } } },
});
```

`model(bytes)` gives the shapes by node name, each where it stands, with its colours and pictures. Two called `wheel` become `wheel` and `wheel 2`.
`moving(cart)` keeps the groups, sockets, bones and clips. Give it only what changes. A replacement keeps its hinge unless you give
`pivots: { wheel: [0, 0.2, 0] }`. A new part can `.follow("wheel")`, `.follow("Head")` or `.follow(cart.coat!)` to take the weights and morphs of a skin.
A cut or a round carries the weights along. Points without weights take them from the nearest surface. At most four bones move each point of a changed mesh.
`parts: { wheel: null }` takes a part out. If something hangs on it or a clip moves it, the error names it.

Add a form beside the ones in the file with `parts: { lid: cart.lid!.morph("dent", ([x, y, z]) => [x, y - 0.03 * Math.max(0, 1 - 20 * Math.abs(x)), z]) }`.
Give it a fresh name. Old clips leave it off. A new one turns it on with `lid: { 0: {}, 1: { dent: 1 } }`.

A clip can move an old bone by name. The same name replaces a clip. `clips: { spin: null }` takes it out.
In a job with `change` or a question about a saved model, write `import cart from "model"` in place of reading the file.
For a wheel inside a frame, `cart.wheel` and `cart["frame.wheel"]` give the same shape. A question lists paths and an edit lists
node names, each shape once. Either spelling works for `parts` and `pivots` in an edit. Literal node names take precedence
over paths. A repeated path gets a number just like a repeated name.
Export the shapes alone to leave out movement. Take one pose with `model(bytes, { clip: "walk", at: 0.5 })`.
Use a GLB with one scene of triangles. Leave out `--web` and `--packed` when keeping movement.

`prepareGlb(bytes)` puts each picture’s offset, scale and turn into its UVs. Pictures on one material can use different UVs.
`model` does this itself for PNGs. For embedded JPEG or WebP, use `model(prepareGlb(bytes, { decode }))`.
The function `decode(bytes, mimeType)` receives a `Uint8Array` and `"image/jpeg"` or `"image/webp"`.
Return `{ width, height, pixels }` synchronously. Give `pixels` as a `Uint8Array` of red, green, blue and alpha bytes,
top row first, with the colours independent of alpha. The result is a GLB with PNGs for pictures, measurements and edits.
Embed pictures in the binary chunk or as base64 data URIs.

### A new skeleton

For one standing figure facing +Z, write `const bones = person(old)` and `export default moving(old, { bones, clips })`.
Centre it on x = 0. Leave out scenery and anything held. The arms can hang down, reach out or lie between.
Flesh measures the legs and neck, then looks for the left elbow and wrist along the arm. It mirrors the left side.

Check the joints first. Import `showBones` and export `showBones(old, bones)` on its own. Run with `--from front` to see the front and side together.
Correct a joint in metres with `person(old, { LeftLowerArm: [0.32, 1.05, 0.02] })`.
If hair hides the neck, try `person(old, { heads: 4 })` for a figure four heads tall. For a bent or asymmetric figure, give the bones yourself.

Give the shapes new bones with `bones`. A tail, a wing and a leg work the same way.

```ts
import { readFileSync } from "node:fs";
import { model, moving } from "flesh";

const cart = model(readFileSync(new URL("./cart.glb", import.meta.url)));
const axle = { from: [0, 0.2, -0.3], to: [0, 0.2, 0.3] } as const;
export default moving(cart, {
  bones: { axle, frame: { from: [-0.4, 0.4, 0], to: [0.4, 0.4, 0] } },
  parts: { wheel: cart.wheel!.follow("axle") },
  clips: { roll: { axle: { 0: {}, 1: { turn: [0, 0, 90] } } } },
});
```

- This starts again from the shapes where they stand. It keeps their colours, pictures and morphs. The visible pose becomes the rest pose.
  It flattens groups and replaces the old bones. A socket keeps its place and direction. To put a socket or a rigid part on a bone,
  write `attach: { socket_grip: "RightHand", hat: "Head" }`. A socket on a bone of the same name keeps following it.
  Clips keep playing when their targets and rest frames still match. The notes name old clips left out. To keep the old skeleton, leave out `bones`.
- Put the bones inside the skin. Each point looks inward for a bone. Its neighbours along the surface share the pull, up to four bones at a point.
  A hole in the skin is fine. Where two legs share the very same points, separate them first.
- For machinery, give a rigid assembly and its bone the same name. If its pieces would follow several bones without bending,
  the matching bone carries them together. An explicit `attach` or `.follow` wins.
- Loose pieces such as eyes move as a whole. Check the places the build lists. Give a part `.follow("Head")` to hold it there.
  For a loose piece in a larger mesh, name one bone on a few of its points. For example, `coat.follow(([, , z]) => z > 0.3 ? { Chest: 1 } : undefined)`
  holds a button by its front. Only pieces with no bone running through them take a single pin this way. On the skin, only the points named change.

### Voxels

```ts
import { voxels } from "flesh";

const tree = voxels([5, 7, 5], (g) => {
  g.box([2, 0, 2], [1, 4, 1], "#75482d");
  g.ellipsoid([0, 2, 0], [5, 5, 5], "#508645");
  g.layer(4, [".....", ".....", ".....", ".....", ".o..."], { o: "#d43" });
  g.mirror("x");
});
export default tree.up(7 / 32);
```

`voxels([width, height, depth], paint, { unit: 1 / 16 })` makes one shape on a centred grid. Each side takes 1 to 4096 cells.
The grid, with one empty cell around each side, must fit in 258³ cells.
`unit` is the width of a cell in metres. The shape has one square for each exposed side, with no faces between neighbours.

- `box` and `ellipsoid` take the first cell, the size in cells and a colour. The ellipsoid fills cells whose centres fall inside it.
  Count from `[0, 0, 0]` at the bottom left at the back. Later colours replace earlier ones. Use `null` to erase.
- `layer(y, rows, key)` reads across from the left, row by row from back to front. A dot or space leaves the cell alone.
- `mirror("x")` copies paint across the middle into empty cells. Pick `"y"` or `"z"` for the other directions.

Read `tree.count` for filled cells, `tree.voxelSize` for the grid dimensions and `tree.colors` for the number of colours still in use,
including those inside. As on any shape, `tree.size` measures what was built in metres.

Run `flesh tree.ts --vox` to save `tree.vox` alongside the GLB. A job returns the same bytes in `done.vox` automatically.
Each exported grid becomes one named object in MagicaVoxel, including separate grids put together with `join`.
The file keeps the cells and colours from the grid, including hidden ones. It leaves out other shapes, later surface paint
and animation. Operations that replace the grid surface, such as rounding or bending, leave no grid to save.

For VOX, keep each side at most 256 cells long and use at most 255 colours across all grids. Give them the same cell width,
line up their edges on whole cells and turn them in multiples of 90°. If the grids cannot fit, the GLB still builds and the
report says why there is no VOX file.

## Placing

| Write | Get |
| --- | --- |
| `.up .down .left .right .front .back (metres)`, `.at(x, y, z)` | moved by that much |
| `.on(other, sink?)`, `.under .rightOf .leftOf .inFrontOf .behind` | against another shape, centred on it. `sink` pushes it in, so no gap shows |
| `.stand()` | its lowest point on the ground |
| `.tilt(degrees)`, `.spin(degrees)`, `.lean(degrees)` | the top toward the front, around Y counter-clockwise from above, the top to the right |
| `.turn(axis, degrees, about?)` | around `"x"`, `"y"`, `"z"` or any `[x, y, z]`, through the origin or through the point `about`: `arm.turn("z", 25, shoulder)` |
| `spot.onto(cap, [x, y], out?)` | laid on the surface of `cap` where you see `x`, `y` from the front, and bent to follow it: spots, eyes, badges, patches, buttons. `[x, y, z]` is the place nearest to that point, for the back and the top. Make it around the origin with its front to +Z |
| `belly.near([x, y], out?)` | that point of its surface, `out` above it: `[x, y]` as you see it from the front, `[x, y, z]` the nearest place. A list of points gives a list: `tube(belly.near(points), 0.01)` is a strap. Draw with `[x, y]`, as a line held away from the surface shrinks on its way to the nearest place |
| `.scale(x, y?, z?)` | bigger or smaller |

Turning and scaling happen around the origin, not around the shape. So **turn first, move after**: `.lean(20).up(1)`.
To place one thing by another, a shape has `shape.size` and `shape.middle`, and its two corners are `shape.bounds.low` and `shape.bounds.high`, each `[x, y, z]`.

`const { triangles, area, volume } = hull.measure()` counts the triangles, measures their area in square metres and gives the
signed volume in cubic metres for a closed shape. An inside-out shell counts against the volume. Joined pieces count separately,
even where they overlap. Use `.union` first for one solid. The other counts are `vertices`, `faces` before splitting, connected
`pieces` and `openEdges` with no opposite side. An open shape has no `volume`.

For one imported shape, `coat.pieces()` lists each loose piece by `number`, `size`, `center`, count of `faces` and `shape`.
Numbers start at 1 in first-face order. Exact matching positions join across texture seams, even at a single point.
A heap already has its own array `coins.pieces` of the things dropped into it. For a cut or an edit, check the numbering again.

```ts
import { box, join } from "flesh"

const coat = join(box(0.5, 0.7, 0.2), box(0.1, 0.07, 0.02).front(0.11))
const buckle = coat.piece(2)
export default { buckle, cloth: coat.withoutPiece(2) }
```

Use `coat.withPiece(2, buckle.up(0.01))` to keep them together. On an open surface,
`coat.keepFaces(([, y]) => y > 1)` keeps whole faces by their centres and `coat.cutFaces(([, y]) => y > 1)`
removes them. Both keep the original pivot, weights, materials and texture coordinates. The cut edge stays open.

For a clean mirror, use `coat.trim([0, 0, 0], [1, 0, 0]).mirror("x").weld()`.
The plane passes through the first point and the direction points at the side to remove.
The cut passes through faces, interpolating UVs at the new corners. Weld joins points in exactly
the same place when their skin and morph data agree. UVs on the two sides can differ.

To take off a hand and cap both sides, place a disc at the wrist. Aim its normal towards the hand.
The radius must reach through one closed ring of skin. The body can have holes elsewhere.

```ts
import { rod } from "flesh"

const body = rod([0, 1.2, 0], [0.7, 1.2, 0], 0.05)
const { rest, part } = body.section([0.55, 1.2, 0], [1, 0, 0], 0.08, "#683b24")
export default { body: rest, leftHand: part }
```

The body keeps its pivot. The detached part turns around the disc centre. A new point on an edge
takes its weights and colour from that edge and its UVs from each side separately.
For embedded JPEG or WebP, `model(bytes, { decode })` accepts the same synchronous RGBA8 decoder as `prepareGlb`.
A script given an imported model uses the pictures prepared by its host.

## Many

`.mirror("x")` adds a reflected copy. `.flip("x")` gives the copy alone. `.corners(width, depth)` puts four on a rectangle.
`.around(count)` makes a ring around Y. Move the shape out first. `.row(3, [2, 0, 0])` adds copies 2 m to either side.
`join(a, b, …)` makes one shape. `each(parts, (shape, name) => …)` changes every part, including those in groups.

### A heap

```ts
import { box, drum, heap } from "flesh";
const chest = box(0.44, 0.14, 0.32).stand().cut(box(0.4, 0.18, 0.28).stand().up(0.02));
const coins = heap(drum(0.045, 0.009).color("#e8ac37").metal(), 40, { in: chest, seed: 3 });
export default { chest, coins };
```

Give the piece its colour, grain and UVs first. For a shallow pile visible over the rim, put a shelf under it.
Count the triangles in one coin before choosing how many to drop. Look from above and from the side.
Each closed piece drops, tips and slides into place before the next falls. `coins.pieces` gives them one by one.
With `in`, the middle of each stays below the rim. A lid over the middle stays clear.
Use `{ on: table, wide: 0.3 }` to drop them across the middle 30 cm of a surface, or leave out `on` for the ground at y = 0.
A drop off the edge is tried again. Give a list such as `[apple, pear]` to mix shapes. Another `seed` changes the heap.

## Form

| Write | Get |
| --- | --- |
| `.round(radius, steps?)` | soft edges, wherever faces meet at more than 40 degrees. Where there is no room for the radius, less |
| `.chamfer(width)` | cut edges |
| `a.cut(b, …)` | a without b: holes, slots, a hollow. Let b stick out, so no thin skin is left |
| `a.union(b, …)` | one closed solid, without the walls inside |
| `a.keep(b, …)` | only where both are |
| `.taper(top)` | narrower toward the top, to that share of its width |
| `.twist(degrees)` | the top turned. Needs rings along its height: `box(1, 2, 1).subdivide(3, 1).twist(90)` |
| `.move(([x, y, z]) => [x, y, z])` | any bend you can write. To shift a shape, `.at` or `.up` |
| `.subdivide(times?, sharp?)` | a soft body from a few coarse rings or a pushed box, a little smaller. `([x, y, z]) => (y < 0 ? 1 : 0)` keeps the edges there sharp, 0.5 half. `.subdivide(2, 1)` keeps them all: the same form, with points to bend |
| `blend(radius, a, b, …, options?)` | one skin in which the shapes flow into each other, as clay does: all that is alive. See below. Options: `{ triangles, fade }` |
| `.remesh(size)` | one new skin of even squares, with a crease where parts meet. Do it before pictures |
| `.relax(times?)` | bumps evened out. Needs many points, as `.remesh` gives |
| `panel.triangulate()` | split every face into triangles as the GLB writer does, for a later bend or a colour per triangle |
| `.simplify(triangles)` | the same form with at most so many triangles |
| `twig.card({ size, faces, name })` | a twig of leaves as one light sheet with its picture on it, clear between the leaves: see Leaves |
| `.along([[x, y, z], …])` | an upright shape laid along a line, bottom first, in proportion: a frond that arches, a branch that hangs |

To round a cut edge, cut first.

Which way to put two forms together: `join` for parts that a maker would fix together, and for all that has its own colour; `union` where
a game sees the inside, or before a `.round()` of the seam; `blend` where flesh, clay or snow flows from one into the other; `loft` where one
body changes its cross-section.

### Anything alive: blend

A body, a hand, a root, a hill of snow: `blend(radius, …)` makes one skin in which the shapes flow into each other, as if a finger of that
radius had smoothed the clay between them. Away from the seams each keeps its form. Shapes that are `join`ed first stay apart from each other,
and `[shape, radius]` has a radius of its own.

```ts
import { ball, blend, join, tube, type Shape } from "flesh";
const both = (s: Shape) => join(s, s.flip());   // joined first, so the left leg doesn't flow into the right one
const belly = tube([[0, 0.2, 0], [0, 0.36, 0.02], [0, 0.64, 0]], [0.15, 0.21, 0.1], 32, { smooth: 5 });
const arm = tube([[0.08, 0.57, 0], [0.24, 0.5, 0.01], [0.32, 0.37, 0.06], [0.335, 0.31, 0.085]], [0.07, 0.062, 0.062, 0.02], 20, { smooth: 4 });
const leg = tube([[0.09, 0.3, 0], [0.11, 0.14, 0], [0.115, 0.05, 0.01]], [0.1, 0.085, 0.07], 20, { smooth: 4 });
const foot = ball(0.075, 24).scale(1, 0.62, 1.45).at(0.12, 0.047, 0.045);
const head = ball(0.26, 32).scale(1.06, 0.94, 1).up(0.86);
const muzzle = ball(0.1, 24).scale(1.15, 0.8, 0.8).at(0, 0.8, 0.23), ear = ball(0.09, 24).scale(1, 1, 0.55).at(0.19, 1.07, 0);
const bear = blend(0.06, belly, both(arm), both(leg), both(foot), head, [muzzle, 0.03], [both(ear), 0.02]).color("#c98a5a").skin();

const palm = tube([[0, 0, 0], [0, 0.05, 0], [0, 0.115, 0.004], [0, 0.155, 0.014], [0, 0.172, 0.02]],
  [[0.03, 0.024], [0.046, 0.026], [0.048, 0.024], [0.032, 0.018], [0.008, 0.005]], 24, { smooth: 4 });
const thumb = tube([[0, 0.045, 0.004], [-0.052, 0.068, 0.018], [-0.07, 0.1, 0.026], [-0.071, 0.114, 0.029]], [0.018, 0.02, 0.015, 0.005], 16, { smooth: 4 });
const mitten = blend(0.02, palm, thumb).color("#b8433a").cloth();   // the thumb starts inside the palm and comes out low, at the side
export default { bear, mitten: mitten.right(0.65).stand() };
```

- The radius is about half the thickness of the thinner part: 0.06 for a shoulder, 0.02 for a thumb, 0.01 for a nose. Too large, and a neck is gone.
- Let the shapes go into each other, and let a tube start inside the body, so no flat end shows.
- Each place has the colour and material of the nearest shape, and colours fade over the radius. `blend(…, { fade: 0 })` ends them in a line.
  Pictures go on afterwards, and so do eyes: `join` them on.
- `{ triangles: 1500 }` makes a light one. Bones: `.follow([…])` on the whole skin bends it as one.

### Leaves

Many small leaves, as on a tree, a bush, a fern or ivy, are cards: model one twig, growing up, and hang copies of its card.

```ts
import { curve, join, plate, rod } from "flesh";
const leaf = plate(curve([[0, 0], [0.045, 0.14], [0, 0.34], [-0.045, 0.14]], 4, { closed: true }), 0.004).color("#7fa646").leaf();
const twig = join(rod([0, 0, 0], [0, 1, 0], 0.01).color("#7d8c42"), ...Array.from({ length: 12 }, (_, k) => leaf.lean(k % 2 ? 40 : -40).up(k * 0.085)));
const card = twig.move(([x, y, z]) => [x, y, z - Math.abs(x) * 0.4]).card({ faces: [2, 5] }); // folded along its stem
const hang = (out: number, top: number, end: number) => card.along([[0, top, 0], [0, top, out * 0.6], [0, end, out]]);
const crown = join(hang(1, 2.1, 0.6).around(12), hang(0.8, 2.3, 1.2).around(9).spin(15), hang(0.5, 2.4, 1.8).around(6)).lit();
export default { crown };
```

The card shows what the twig shows from the front, on both sides. A few big leaves with air between them read best. The fold keeps it from being
a line from the side, and `faces`, across and along, are what it bends at. `.lit()` comes last, on all cards at once: it lights the crown as one soft form, or as the one
you give, `.lit(ball(1.4).up(2))`. Only what shows on both sides, as a card does, turns its front to the light: a blade of grass with a triangle for each side keeps both. Put a plain dark ball inside where the sky shows through. All copies share one picture, after `finish` too.
**Ivy lies on its wall.** Model a sprig that hangs down: five to nine broad leaves in two or three greens, turned to both sides of a thin stem. Lay its card
on a plain shape as large as the wall, not on the stones themselves, or it sinks into every gap:

```ts
import { box, join, plate, random, rod } from "flesh";
const chance = random(7), leaf = plate([[0, 0], [0.03, -0.025], [0, -0.095], [-0.03, -0.025]], 0.002);
const sprig = join(rod(0.36, 0.003).down(0.18).color("#477332"), ...Array.from({ length: 7 }, (_, k) =>
  leaf.color(k % 3 ? "#568433" : "#729641").lean(k % 2 ? 50 : -50).down(k * 0.055))).card({ faces: [2, 5] });
const wall = box(0.94, 2.44, 0.74).round(0.05).stand();
const ivy = Array.from({ length: 40 }, (_, k) => sprig.scale(chance(0.7, 1.1)).lean(chance(-30, 30)).onto(wall, [chance(-0.4, 0.4), chance(0.4, 2.2), 1], 0.004 + (k % 6) * 0.003));
export default { wall, ivy: join(...ivy) };
```

**A fern is a crown of fronds.** One frond has 20 to 30 pairs of narrow leaflets close together, longest a third of the way up and short at the tip. Hang it with
`along` in two or three rings from one brown heart: the outer ones long and bent to the ground, the inner ones short and upright.

Where each leaf counts, as on a palm, a water lily or a flower, model it with `plate`. A calm tree far off, or one of plain
rounded clumps, needs no leaves at all: a few balls grown together.

## Colour and material

```ts
import { ball, box, drum, material, ring, rock } from "flesh";
const gold = material("gold", "#e0a83c", { metal: 1, rough: 0.35 });
export default {
  brick: box(1, 1, 1).color("#c65b3a").stand(),
  sunset: box(1, 1, 1).color("#3a2a22", "#c65b3a", "#f0b070").stand().right(2),
  snow: ball(0.7, 32).paint(([, y]) => y > 0.5 ? "#ffffff" : "#527798").stand().right(4),
  halves: rock(0.7, 6).paintFaces(([x]) => x > 0 ? "#ffffff" : "#222222").stand().right(6),
  grass: box(1, 0.1, 1).paintFaces((p, { normal }) => normal[1] > 0.9 ? "#7ab648" : undefined).stand().right(8),
  tin: drum(0.5, 1).color("#777777").metal(0.3).stand().right(10),
  flame: ball(0.5).color("#000").glow(["#d9571a", "#ffe08a", "#f4701c"]).stand().right(12),
  band: ring(0.3, 0.05).of(gold).stand().right(14),
};
```

A `glow` of strength 1 shows its colour. Past 2 it burns out to white. Black under a flame keeps daylight from washing it out.

Name a `material` for a game to recolour or animate it. Paint and wear stay when the colour changes. Otherwise use `.color()`.

`shape.materials` lists its materials in order of first use. To change only some faces, choose by the middle of each face,
its `normal`, `material` or number `face` from 0. As with `.of`, new material replaces paint. The other faces keep theirs.

```ts
import { drum, material } from "flesh";
const brass = material("brass", "#ca8", { metal: 1 });
export default drum(1, 0.1).color("#456").ofFaces((p, { normal }) => (normal[1] > 0.9 ? brass : undefined));
```

### What it is made of

After the colour, say how it shines and what grain `finish` gives it.

| Write | Get |
| --- | --- |
| `.wood()` | carved grain with knots, along each plank whichever way it is turned, and around the bend of a hook, a claw or a root. **Choose the look that fits, or the wood of all your models is the same:** `.wood("brushed")` has broad painted tones, for what is chunky and cartoonish, `.wood("plain")` is planed smooth, for toys, furniture and small things, and `.wood("weathered")` is grey and split, for a pier or a ruin |
| `.stone()` | grit, pits and a tone for each block |
| `.metal()` | long reflections, faint brush marks, dull spots with age |
| `.leather()` | pebbles and creases, shiny where hands rubbed it |
| `.cloth()` | a weave, soft and without shine |
| `.glaze()` | pottery, enamel, varnish, fruit, a wet mushroom: shiny, deeper in hollows |
| `.skin()` | faces, fur, feathers and whatever is alive: soft, warm in the shade, never dirty. A `.rough(0.4)` in its place makes a plastic toy of it. Keep shine for eyes and a wet nose: `.glaze()` |
| `.bark()` | a living trunk, branch or root: furrows along it and no shine. `.wood()` is for what was sawn or carved |
| `.leaf()` | leaves, grass, petals: soft, each piece a little warmer or cooler than the next, with a rib and faint veins |
| none of them | plain: painted, plastic, bone, paper |

Keep one broad reflection on a windscreen. Set a dark blue pane back in the frame and give it a little
curvature and `.rough(0.12)`. Turn the view to see the reflection travel. On a toy, leave the painted shell
softer with `.glaze(0.34)`. A chip that shows bare tin changes the metal and roughness along with the colour.
Keep the strongest contrasts at the controls or the face.

Roughness runs from 0 (mirror) to 1 (chalk). Try `.metal(0.2)` for polish, `.metal(0.6)` for cast iron and `.wood("plain", 0.35)` for varnish.
`.of(material)` replaces everything, so put it first. Grain follows each piece's longest side. Build a plank wall from planks.

**What is soft swells.** A cushion, a mattress, a velvet lining: the folds go down to nothing, and what lies between them bulges out. Lines drawn on a board stay a board. Buttoned
velvet is rows of cushions on their corners, with a stud where four of them meet:

```ts
import { ball, box, join } from "flesh";
const step = 0.18, side = step / Math.SQRT2;
const swell = (t: number) => Math.sqrt(1 - (2 * t / side) ** 2 * 0.96);
const cushion = box(side, side, 0.11).subdivide(3, 1).move(([x, y, z]) => [x, y, z * swell(x) * swell(y)]).smooth().turn("z", 45);
const rows = <T>(count: number, make: (x: number, y: number) => T) =>
  Array.from({ length: count }, (_, r) => Array.from({ length: 6 + (r % 2) }, (_, c) => make((c - 2.5 - (r % 2) / 2) * step, r * step / 2))).flat();
const opening = box(0.9, 0.54, 0.2).at(0, 0.27, 0.1);
const lining = join(...rows(7, (x, y) => cushion.at(x, y, 0))).keep(opening).color("#a3182b").cloth();
const studs = join(...rows(5, (x, y) => ball(0.014, 14).scale(1, 1, 0.6).at(x, y + step / 2, 0.012))).keep(opening).color("#e0b04a").metal(0.3);
const frame = box(0.98, 0.62, 0.1).at(0, 0.27, 0.03).cut(opening).color("#6b3d22").wood();
export default { frame, lining, studs };
```

### Finish it

```ts
import { box, finish, join, ring } from "flesh";
const planks = box(0.19, 1, 0.04).row(4, [0.195, 0, 0]).stand(), beam = box(0.77, 0.1, 0.05).at(0, 0.7, -0.04);
const door = join(planks, beam).color("#8a5a34").wood();
const handle = ring(0.05, 0.008).tilt(90).at(0.26, 0.5, 0.022).color("#3b3e44").metal(0.5);
export default finish({ door, handle }, 0.4);
```

`finish` paints the whole model in one picture: the grain of every part, soft shade where little light comes, and wear. The number is
how much wear: 0 is new, 0.3 looked after, 0.5 used, 0.8 old. Wear is grime in corners and where parts meet, edges rubbed lighter, dirt near
the ground, and dull spots on metal. Glass and what glows stay clean. That is all the wear an old thing needs: paint no rust or dirt of your own
all over it as well, only the one or two places that tell what happened, such as a dent or a drip under a bolt. `{ size: 512 }` makes a smaller picture for a small prop,
and `{ seed: 3 }` moves the blotches. It comes after all colour and paint, and only `moving` goes around it. Leave it out only where the brief wants flat colour,
such as a sign.

**A comic** takes `comic` in the place of `finish`: each part's flat colour, one darker and cooler tone with a hard edge where the sun doesn't reach, and a dark
line around it all, thicker below and away from the light. It looks so in any game, whatever its lamps do:

```ts
import { ball, comic } from "flesh";
export default comic({ sun: ball(0.5).stand().color("#ffd23f") }, { size: 512 });
```

`{ light: [-1, 2, 1] }` is the way toward the sun, `shade: "#a3a7ba"` what the dark tone leaves of a colour, `line: 0.004` how wide the line is in metres, 0 for none, `ink` its
colour, and `size` that of the picture, 2048 if you don't say. The tones are painted on, so they stay where they are when a part moves. Glass and what glows stay as they are. The line is a second skin,
so a model with it has up to twice the triangles. `ball(1).outline(0.02, "#12131a")` gives one shape such a line without the rest, after `finish` too, and
`material("sign", "#ffd23f", { unlit: true })` is a colour that no light changes.
`flesh sign.ts --dark` draws a model of flat colours as a comic's night has it: a dark room, one hard shade, a pink edge of light on one side and a blue one on the other. The file stays as it is, such
light is a game's to make. Take `shade: "#ffffff"` then, so that no tone is painted on.

All parts share that one picture, so what `.paint(f, 1024)` drew on one part is drawn again with the pixels that part gets. The
picture is 1024 pixels wide, or 2048 where such drawing would go soft. Small, sharp drawing is better made from shapes.

### A picture of your own

```ts
import { readFileSync } from "node:fs";
import { box, material } from "flesh";
const image = { name: "brick", png: readFileSync(new URL("./brick.png", import.meta.url)) };
export default box(3, 2, 0.2).of(material("brick", "#fff", { image }))
  .uv(([x, y, z], { normal: [a, b] }) => Math.abs(b) > 0.5 ? [x, z] : [Math.abs(a) > 0.5 ? z : x, y]);
```

`.uv` gives each corner a place in the picture, from `[0, 0]` at its bottom left to `[1, 1]` at its top right.
The picture repeats both ways. Here one metre is one copy. The same point can take a different colour on the next face.
The second argument has the face's `middle`, `normal` and `material`, the numbers `face` and `corner` from 0, and the old `uv` if any.
For twice as many tiles on a mapped shape, write `.uv((p, { uv }) => [uv![0] * 2, uv![1] * 2])`.
Set `hard: true` on the image for square pixels. Leave out `finish` to keep the picture as it is.

### Touch up an imported picture

To remove a buckle mark, copy a clean strip of the original belt across it. Use the same coordinates as
`.uv`, from the bottom left. To find the patch, inspect the old `uv` at corners near the buckle with
`belt.uv((p, { uv }) => { if (p[2] > 0.1) console.log(p, uv); return uv! })`.

```ts
import { readFileSync } from "node:fs"
import { model } from "flesh"

const { belt } = model(readFileSync(new URL("./belt.glb", import.meta.url)))
export default { belt: belt!.retouch(([u, v], { at }) =>
  u > 0.4 && u < 0.6 && v > 0.25 && v < 0.75 ? at(u - 0.25, v) : undefined) }
```

`.retouch` visits each pixel centre in each material's colour picture. Return a colour or leave the
pixel alone. The second argument gives `material`, `width`, `height`, the original `color` before tints
and `at(u, v)` for another original pixel. Alpha, UVs and other maps stay in place. Faces sharing that
material and patch on the shape see the same edit. To change just one loose piece, use
`belt.withPiece(2, belt.piece(2).retouch(f))`. The host can keep untouched JPEGs. Edited pictures use PNG.

### A model sheet

In a job, `import { references } from "pack"` and use `sheet(references.radio.png, 0.3)` for a picture named radio.

Draw the front, side and back in that order on a transparent or plain ground. Leave the top left pixel clear of the drawing.
Here a radio stands 0.3 metres tall, with a box above two feet.

```ts
import { readFileSync } from "node:fs";
import { box, paint, sheet } from "flesh";

const plan = sheet(readFileSync(new URL("./radio.png", import.meta.url)), 0.3);
const [left, right] = plan.front.spans(0.16)[0]!;
const [rear, nose] = plan.side.spans(0.16)[0]!;
const body = box(right - left, 0.25, nose - rear).up(0.175);
const feet = plan.front.spans(0.02).map(([a, b]) => box(b - a, 0.05, nose - rear).at((a + b) / 2, 0.025, 0));
const radio = { body, left: feet[0]!, right: feet[1]! };
export default paint(radio, plan.project, 512);
```

Each view is centred on its outline, with its feet at zero. `spans(y)` gives each solid stretch in metres along X, or Z for
the side, in increasing order. `plan.back.color(x, y)` gives a hex colour or `undefined` on the ground. The right side looks
towards the left of the page. For the other side use `sheet(png, 0.3, { side: "left" })`. The two widest clear gaps separate
the views. To choose the columns yourself give `cuts: [300, 560]`. On plain ground `tolerance: 8` allows each channel to
differ that much from the top left pixel. On transparent ground alpha below 128 is clear.

`body.paint(plan.project, 512)` takes the view facing the surface most directly, using the side for both sides and keeping
the old colour where the drawing is clear. Hidden surfaces can pick up the same marks. `plan.fit(radio)` gives `front`,
`side` and `back` from 0 to 1, the area in both outlines divided by the area in either. It measures the mesh where it stands,
including parts beyond the drawing, on a grid up to 2048 pixels across. A perfect match scores 1.

### Painted pictures

`.paint(f)` colours corner points, so it is as fine as the mesh. `.paint(f, 1024)` lays a picture of 1024 pixels over the whole
shape and calls `f` for each of them. `here` says what the surface is like there, for moss, rust, patterns and stripes:

```ts
import { box, join, mix, noise } from "flesh";
const planks = box(0.8, 0.145, 0.6).row(4, [0, 0.15, 0]).stand();
const frame = box(0.08, 0.6, 0.08).corners(0.76, 0.56).stand();
const crate = join(planks, frame).color("#8a5a34").paint(([x, y, z], here) => {
  let c = mix(here.color, "#5d3a20", noise([x * 0.15, y, z], 0.03)); // grain along x: blotches of 3 cm, stretched
  c = mix(c, "#d9b184", here.edge);                                 // rubbed pale on the edges
  return mix(c, "#2c2018", here.hollow);                            // dirt in corners and where parts meet
}, 512);
export default { crate };
```

Give back a colour, or `{ color, rough, metal, glow, bump }` with any of them, so rust is dull where brass shines and a flame is
brightest at its heart. `bump` raises the surface by that many metres, or presses it in below 0, for the light only: wood
grain, scratches, stitches, hammered steel. A thousandth of the model's size is already a lot. What a part is made of shows through
paint: say `.wood()` too, and paint only the rest, or leave the word out and paint all of it.

Without a size, a colour goes to each corner, and only what asks for more makes a picture, 1024 wide. `here` has `color`, `normal` (`normal[1]` near 1 faces up), `edge` and `hollow`, both 0 to 1, `open`
(1 out in the open, 0 deep inside), `along` (the long way of the piece, for grain and folds), `rough` and `metal`. `mix(a, b, amount)` blends two
colours, and `noise(point, size, seed?)` is cloudy chance from 0 to 1: mix two near colours with it, for strong clouds look like dirt. `here.material.name` says what is being painted, and
`paint(model, f, 1024)` paints all the parts of a model in one picture. Keep it quiet: broad, soft changes read better in a game than speckles. A liquid most of all: soup, tea or water is one
colour, a little darker where it is deep, with a few large drops or bubbles.
Paint a marking with a hard switch, `y > 0.3 ? "#e8762c" : "#fff4e0"`: its edge is smoothed for you, and a blend of your own only blurs
it. What stands out or cuts in is a shape, laid on with `.onto()`: the cuts in a loaf, a badge.

**An old console's look,** that of a PlayStation game of 1998, takes `psx` in the place of `finish`:

```ts
import { box, psx } from "flesh";
export default psx({ post: box(0.2, 1, 0.2).stand().color("#875334").wood() }, { size: 128, wear: 0.5 });
```

It paints one small picture with hard pixels: folds along cloth, grain along wood, blotches on stone and skin, soft shade, light from above and grime below, in the few colours such a
console had. There is no other map, and nothing shines. Say what each part is made of, for the brush follows it, and draw on it before with `.paint(f, 256)`: a face, a patch, a rune. `size` is 16 to 512, usually 32 to 256,
`contrast: 1.4` a stronger brush, `seed` another one. What glows, such as eyes and lit windows, keeps its plain colour. All parts share the picture, so small things that belong
together are parts of one model: `psx({ bottle, feather, boot }, { size: 128 })`.
Spend the triangles on the outline: 5 to 8 sides on a limb, 10 on a robe, 300 to 700 for a figure. A limb that bends has a ring of points at the joint: `tube([shoulder, elbow, hand], …)`.
`flesh customer.ts --psx` draws it as such a game shows it, and a picture more, `customer-fog.png`, in fog from near, further and far: only the outline is left there. `--psx "#22302f,30"` is the fog's colour
and how many metres one sees. It goes with `--at`, `--close` and `--from`.

For hard pixels of your own, `paint(model, f, { size: 128, hard: true })` does only what `f` says. Choose colours in steps, `Math.floor(t * 4) / 4`, not in fades.

`lathe` and `loft` take `colors`: one for each point or ring to blend between them, or one fewer, for each step, to get clean
bands. A list in place of a colour repeats around it:
`["#fff", "#222"]` is a checker. Any other number is spread evenly from the first ring to the last, so three colours are enough for 40 rings.

Edges look soft where faces meet at less than 40 degrees, and all around what is round, from 7 sides up. `.smooth()` softens all of them, `.flat()` none.

For narrow bevels beside broad panels, `box(2, 1, 0.4).chamfer(0.03).smooth(60).weighted()` lets the broad faces guide the light.
`.weighted("area and angle")` also counts how much of the corner each face takes up. It sets the normals. Choose the shape and smooth edges first.

## Kits

Walls, floors, corners, pipes, fences: pieces that a game puts together. Export them all from one script, side by side with air between them, as
`{ straight, corner, gate }`. That is one GLB, and `finish` gives them one picture, so a whole level of them draws fast.

- Make each piece around the origin and move it to its place in the row last, with `.at`: the origin moves along, and a game that puts the piece down puts
  that point there. Its place in the row stays in the file, so set it to 0, 0, 0 when you use the piece.
- Choose a grid, such as 1 m, and let pieces end exactly on it. Where two of them meet, both have the same flat cross-section, and what is
  repeated, such as tiles, is laid so that a joint falls there too.
- Every piece stands on the ground, at y = 0, a floor tile too: `.pivot` keeps the height it is walked on. What goes into the ground on purpose, so that it doesn't float on a slope,
  says how deep in metres: `export const sunk = { fence: 0.3, tree: 0.5 }`, or `export const sunk = 0.3` for the whole model, a kit or not. The run then tells only of what goes deeper.
- Wear goes by the size of each piece. Look at two of them together before you trust the joint: a second script can import the shapes and set them side by side.

`flesh guide wall` is one. A kit shows each piece from the front, then from the back.

## Moving

`moving` gives a model clips that a game plays by name. A clip plays once and stops at its last pose, unless it says `loop: true`. A `.morph` comes before `finish`, and colour, paint and `finish` before `moving`. A clip moves parts:

```ts
import { box, finish, moving } from "flesh";
const chest = box(1, 0.5, 0.7).stand().wood();
const lid = box(1, 0.1, 0.7).on(chest, 0.01).pivot(0, 0.5, -0.33); // its hinge, a little in from the back
export default moving(finish({ chest, lid }, 0.3), {
  clips: { open: { lid: { 0: {}, 0.8: { turn: [-100, 0, 0] } } } }, // at each second, how far it is from how it was made
});
```

`turn` is in degrees around x, then y, then z. Around x, more than 0 takes the top toward the front, around y it is counter-clockwise from
above, and around z the top goes to the left. What bends needs bones:

```ts
import { ball, eye, moving, rod } from "flesh";
const body = rod(1.1, 0.25).stand().follow("spine"), head = ball(0.25).up(1.28).follow("spine");
const eyes = eye(0.055, { apart: 0.16, lid: "#bc8256" }).at(0, 1.3, 0.22).follow("spine");
const arm = rod([0.2, 1.1, 0], [0.46, 0.58, 0], 0.07), wand = rod(0.5, 0.015).at(0.46, 0.58, 0);
export default moving({ body, head, eyes, armR: arm.subdivide(3, 1), armL: arm.flip().follow("spine"), wand: wand.follow("handR") }, {
  bones: {
    spine: { from: [0, 0.6, 0], to: [0, 1.15, 0] },
    upperR: { from: [0.24, 1.1, 0], to: [0.4, 0.84, 0], on: "spine" }, // hangs on the spine
    handR: { to: [0.46, 0.58, 0], on: "upperR" },                      // starts where upperR ends
  },
  clips: {
    wave: {
      upperR: { 0: {}, 0.4: { turn: [0, 0, 100] }, 1.6: { turn: [0, 0, 100] }, 2: {} },
      handR: { 0.4: {}, 0.7: { turn: [0, 0, 50] }, 1: {}, 1.3: { turn: [0, 0, 50] }, 1.6: {} },
      eyes: { 0.9: {}, 1: { blink: 1 }, 1.1: {} },
    },
    breathe: { loop: true, spine: { 0: {}, 1: { move: [0, 0.01, 0] }, 2: {} } }, // ends as it starts
  },
});
```

- A pose has `move` (metres), `turn` and `scale`. A bone turns around its `from`, and takes what hangs on it along.
- Every point follows the bones near it. A limb needs a few rings of points around each joint to bend. `sword.follow("handR")` holds
  a part stiffly to one bone. `sleeve.follow(["Chest", "LeftUpperArm", "LeftLowerArm"])` bends a shape softly with those bones and no others: write it for sleeves,
  robes, beards and hair, or they stick to what is beside them. `leg.follow(([x, y, z]) => ({ hip: y, knee: 1 - y }))` shares each point as you say:
  that is for what the bones near it can't know, not for a body and its legs, where one wrong share pulls the belly out into points.
- A part hangs on another part the same way, in chains too: `handle.follow("lid")` goes wherever `lid` goes, and `ring.follow("handle")` with it. A clip can still
  move each of them. It needs a part that is stiff: on one that bends, name the bone, or give the shape itself, `badge.follow(coat)`, to ride on the skin.
- `eyes.morph("blink", ([x, y, z]) => [x, 1.4 + (y - 1.4) * 0.1, z])` gives a shape another form, for a clip to turn on from 0 to 1.
  The form can be the same shape built again from the same pieces, bent in another way: `up.morph("limp", join(stem.along(low), leaf.along(rim)))`. Points go
  there in straight lines, so what turns far, as a leaf does, shrinks on its way: give it a form in between.
- What falls or flies, such as drops, sparks or a thrown ball: `moving({ …, drops }, { loose: "drops", clips })`, or the build says that it comes off. A drop has the morph `fall`, from small
  inside the spout to long and under the ground, and jumps back where nobody sees it: `{ 1: {}, 1.36: { fall: 1 }, 1.361: {} }`. Three or four that start one after the other are a stream.
- `look: "LeftHand"` in a clip turns every `eye` to a bone or a part, wherever it goes, or to a place `[x, y, z]`. `look: { 0: "cup", 3: "ahead" }` says it for
  each second. They reach 40 degrees to each side: the head does the rest.
- For a walk or a run, give each bone a list of poses and the clip its `seconds`. The list is spread evenly over them, and in a loop the first
  pose follows the last: `run: { loop: true, seconds: 0.7, thighL: [-35, -5, 30, 5].map((x) => ({ turn: [x, 0, 0] })), … }`. The other leg
  has the same list, begun half way.
- `pose: (t) => ({ upperR: { turn: [0, 0, 90 * t] } })` instead gives all poses of a moment, `t` from 0 at the start of the clip to 1 at its end.
  It needs the clip's `seconds`. A `turn` can be a list, one after the other: `[[0, 0, -75], [-20, 0, 0]]` lowers an arm, then swings it forward.
- Movement eases in and out of its peaks. `ease: false` in a clip makes it even, as a wheel needs.
- `flesh robot.ts --at wave` draws six moments of a clip in `robot-at.png`, and `--at wave,0.7` that second from four sides, over the ground the model stands on: a foot that hangs in the air has its shadow apart from it.
  `--at wave --close wand` follows a part through the six, and `--from right` looks at them from there.
  Every run looks at moments of each clip, too, and says what sinks into the ground, what comes off the rest, which limb goes through another part, and which comes out through its own sleeve.
- What it says and you meant, say in the clip. `fly: { air: true, … }` leaves the ground out of a clip that flies, swims or falls. `sit: { tucks: ["LegL", "LegR"], … }` names the bones or
  parts that go into the rest of the figure on purpose, with all that hangs on them. Everything else is still checked.
- Look at the six moments as someone who doesn't know the clip's name: would they say what happens? A sneeze opens the mouth, and a face and hands act along
  with the body. In a machine follow the force: whatever drives something is joined to it, at every moment.

### Give a movement weight

Shift the hips over the foot that will carry the body **before** the other heel lifts. Keep that foot where it was with
`reach` through the whole step. Bend the knees to gather weight, push up quickly, then hold the high pose long enough
to read it. On landing let the knees take the impact while the chest and hands are still coming down.

`timing` gives you one eased value to share. Each pair is a time and a value. This antenna pulls back, flicks forward,
passes its mark and settles. Its tip follows a little later.

```ts
import { box, moving, timing } from "flesh";
const flick = timing([[0, 0], [0.32, -8], [0.5, 34], [0.63, 26], [0.8, 28]]);
const base = box(0.4, 0.1, 0.4).stand();
const stem = box(0.04, 0.4, 0.04).up(0.3).pivot(0, 0.1, 0);
const tip = box(0.04, 0.3, 0.04).up(0.65).pivot(0, 0.5, 0).follow("stem");
export default moving({ base, stem, tip }, {
  clips: { signal: { seconds: 1, pose: t => ({
    stem: { turn: [0, 0, flick(t)] },
    tip: { turn: [0, 0, flick(t - 0.07) - flick(t)] },
  }) } },
});
```

Here one second makes `t` the time in seconds. For a two-second clip sample at `2 * t`. Outside its keys the curve holds
the nearest end. With `timing(keys, { loop: true })`, finish on the starting value. A delayed hand or tail then draws
on the end of the previous cycle, even at the first frame. Check the loop at full speed, then step through takeoff and
landing with the camera still. Watch the sole against its shadow.

### Painted expressions

```ts
import { ball, expression, moving } from "flesh";
const head = ball(1, 48).color("#ffc571");
const image = ball(1).color("#291d32");
const eyes = expression(head, "blink", { image, at: [0.35, 0.1], size: [0.2, 0.3] }).mirror();
const mouth = expression(head, "mouth", { image, at: [0, -0.2], size: [0.3, 0.25], opens: true, bend: 0.05 });
export default moving({ head, eyes, mouth }, {
  clips: { laugh: { mood: { 0: {}, 0.2: { blink: 1, mouth: 1 }, 0.5: {} } } },
});
```

`expression` gives just the patch. `image` is a cutout PNG as `{ name, png }` or a shape drawn from the front as a card.
Give its centre and open size in metres as seen from +Z. At 1 it shuts to a line (`shut: 0.12` of its height).
`opens: true` reverses that. `bend` lifts the ends of the line in metres. Keep the whole picture on a smooth part of the head.
If skin shows through, raise `out`, which starts at 1% of the longer side. To turn with the head, add `.follow("head")`.
For a head from `model(bytes)`, use its shape in a new model as above. The new model starts with its own clips.

### People, and clips many figures share

`person(1.7)` gives the 22 bones of a figure that tall, named as game engines name them, so one figure's clips play on another. Make the figure with
its arms straight out to the sides, palms down, legs straight, looking to +Z. Put the bones where its joints are, the left side (+X) only, and
build the body around them: `person(1, { Neck: [0, 0.6, 0], Head: [0, 0.63, 0], … })`. `heads: 3` among them is a cartoon's proportions. The names are Hips, Spine, Chest, Neck, Head and HeadTop,
and with Left before them Shoulder, UpperArm, LowerArm, Hand, HandTip, UpperLeg, LowerLeg, Foot, Toes and ToesTip. A bone Root carries them all.

**Nobody forgives a hand on backwards.** Thumbs are in front of a hanging arm and on top of one held out. Say which way a palm faces and let `reach` do the
turning: `reach(bones, "RightHand", cup, { palm: [1, 0, 0], fingers: [0, 0, 1] })`. Left out, the hand goes on in line with its forearm, which is always
right. The build refuses hands, elbows, knees and feet that are bent as no body can be, at every moment of every clip, and a head turned too far. Bones of your own need the
palm said once, `handR: { …, palm: [0, -1, 0] }` as you made it. Every build of a figure also draws `robot-hands.png`: each hand from its palm, its
back, its thumb side and the front, and the face. Look at it every time: is the thumb nearest in the third picture, and do all fingers bend toward the palm?

Only when the brief asks for a body that no one has, as a horror game may, declare it, with the reason: `clips: { turn: { …, unnatural: { Head: { from: 0.4, to: 1.2,
why: "the neck snaps round" } } } }`, or `unnatural: { LeftHand: "sewn on backwards" }` beside `bones` for all the time, or `unnatural: "a thing with no bones"` for the
whole figure. The rest is still checked, and the build lists what was declared. Never use it to get past the error: mend the pose.

**What hangs in a hand hangs straight down.** Give a lantern, a bucket or a bag a bone of its own in the grip, `Lantern: { on: "RightHand", from: grip, to: below }` beside those of `person`, and
`carry(bones, "Lantern", { poses })` keeps it upright whatever the arm does. `poses` are all of the figure's, `swing: [6 * Math.sin(2 * Math.PI * t), 0, 0]` lets it swing.
`{ at: hip, turn: [0, 20, 0] }` takes it to a place instead and says how it stands there: a helmet that is worn in one clip and held under the arm in the next.

`reach(bones, "LeftFoot", place, { poses })` bends the limb so that the foot or hand is at `place`, whatever its length. A limb that was made bent goes on bending that way, a bird's knee too;
`bend: [0, 0, -1]` says another. `poses` says what the bones above do then. So clips written once fit every figure. Put them in a file that all of them import:

```ts
import { ball, moving, person, rod, reach, tube, type Body } from "flesh";

const arm = (s: 1 | -1, swing: number) => ({ turn: [[0, 0, -75 * s], [-swing, 0, 0]] as const }); // down from the shoulder, then forward

export const moves = (bones: Body) => {
  const leg = bones.LeftUpperLeg.from[1] - bones.LeftFoot.from[1];
  const step = (side: "Left" | "Right", t: number, Hips: { move: [number, number, number] }) => {
    const [x, y, z] = bones[`${side}Foot`].from;
    const up = Math.max(0, Math.sin((2 * t - 1) * Math.PI)); // on the ground for half the time
    const ahead = leg * 0.3 * (t < 0.5 ? 1 - 4 * t : -Math.cos((2 * t - 1) * Math.PI));
    return reach(bones, `${side}Foot`, [x, y + leg * 0.12 * up, z + ahead], { poses: { Hips }, turn: [18 * up, 0, 0] });
  };
  return {
    walk: { loop: true, seconds: 0.9, pose: (t: number) => {
      const Hips = { move: [0, leg * (-0.06 + 0.015 * Math.sin(4 * Math.PI * t)), 0] as [number, number, number] }; // low enough to reach
      const swing = 24 * Math.cos(2 * Math.PI * t);
      return { Hips, LeftUpperArm: arm(1, -swing), RightUpperArm: arm(-1, swing), ...step("Left", t, Hips), ...step("Right", (t + 0.5) % 1, Hips) };
    } },
  };
};
const bones = person(1.2);
const legs = tube([bones.LeftUpperLeg.from, bones.LeftLowerLeg.from, bones.LeftFoot.from, bones.LeftToes.to], 0.045, 12, { smooth: 3 }).mirror();
const arms = tube([bones.LeftShoulder.from, bones.LeftLowerArm.from, bones.LeftHand.to], 0.035, 12, { smooth: 3 }).mirror();
const body = rod(0.4, 0.105).up(0.805), head = ball(0.105).up(1.09).follow("Head");
export default moving({ legs, arms, body, head }, { bones, clips: moves(bones) });
```

Import `moves` in each figure. Flipping keeps the bone, so write `shoe.flip().follow("RightFoot")`.

### Legs and arms that move by themselves

To run and shoot together, share the bones between two `layers`. Each takes all that hangs on its first bone, down to where another layer begins.

```ts
import { box, moving, person, rod } from "flesh";
const bones = person(1.7);
const parts = { base: rod(1, 0.2).stand().follow("Hips"), barrel: box(0.12, 0.12, 0.6).at(0, 1, 0.2).follow("Spine") };
export default moving(parts, { bones, layers: { legs: "Root", arms: "Spine" }, clips: {
  run: { layer: "legs", loop: true, seconds: 0.46, speed: 3, extras: { stance: 0.3 }, Hips: [{}, { move: [0, 0.02, 0] }] },
  aim: { layer: "arms", loop: true, seconds: 3, Spine: [{}, { turn: [0, 20, 0] }] },
  shoot: { layer: "arms", seconds: 0.3, Spine: [{}, { move: [0, 0, -0.1] }, {}] },
  roll: { seconds: 0.75, Root: { 0: {}, 0.75: { turn: [0, 0, 360] } } },
} });
```

- The build refuses a clip that moves a bone of another layer. `flesh robot.ts --at run+aim` draws both at once, and `--at run+shoot,0.05` that moment from four sides.
- The arms go along with the hips. So in clips for the legs, let the hips move and not turn, or the aim swings with every step. Pose the arms as if he stood.
- Clips of one layer that follow each other begin and end in one pose: that of `aim`, or of standing.
- `speed` is how fast a walk or run in place goes over the ground, in metres a second. The build measures the feet while they stand, and says if they go at another speed:
  in a game they would slide. While a foot is down it goes back evenly: `speed * seconds * stance` metres, if it is down for that share of the clip.
- The file has `loop`, `layer` and `speed` in the clip's `extras`, and there also what you put into `extras` yourself: when a foot lifts, when the hand lets go.
- `whereIs(bones, "Head", [0, 1.3, 0], poses)` is where that place on him went in a pose. Who falls or rolls lies on the ground when the lowest of a few such places does:
  move the hips up by as much as it is below 0.

### Figures worth looking at

What gave earlier figures away, and what to do instead:

- **Small head, thin limbs.** A cartoon is about 3 heads tall: `person(1.2, { heads: 3 })` puts the joints there, with the waist at 45 in 100 and a hand half a head
  long. A dwarf has 2.8 to 3.2 heads, a wizard 3.2 to 3.5. Places of your own go before it. Clear air between arms and body.
- **A coarse, angular outline.** Few points, `smooth: 4`, and 32 to 44 sides on a robe, a head or a beard.
- **Arms of no known length.** Hanging, a hand ends beside the hip. Raised, it just clears the top of the head, on a bear or a doll as well. Bend an arm that has
  to reach further, or move the body: a longer one is what people see first.
- **Pieces that show.** One tube from the neck to the hem, one from the shoulder to the cuff, each with `.follow([bones])`. Grow nose, ears and
  cheeks out of the head with `blend`. Only what is another material is another part.
- **A crude face.** One feeling, said by brows, lids and mouth alike, that reads from across a room. Everything curves: a straight edge or an even row looks flat. `eye()` big and low on the head, with a
  `lid`; brows thick in the middle and thin at the ends; a mouth is a thin line.
- **Fingers like beans, or a hand on backwards.** Don't build hands: `hand(bones, "RightHand", { pose })` makes one skin with a palm, a thumb and fingers that taper and
  bend, on that bone, on the right side and the right way round. See below.
- **Standing to attention.** Put the weight on one leg: `Hips: { move: [0.035, 0, 0], turn: [0, 6, 8] }` goes over the left foot and lifts that hip, `Spine: { turn: [0, 0, -6] }` and
  `Chest: { turn: [0, 4, -9] }` tilt the shoulders the other way. The other foot goes ahead and out. Turn and tip the head toward what the hands do, and let
  `look` take the eyes there. No two limbs do the same: one hand holds the pot, the other rests on the hip. Feet, and a robe's hem, stay down if they follow "Root", too.
- **Too many small bits.** A robe, a belt and a beard are enough. What nobody would miss from across a room, leave out.
- **No idea of its own.** Who is it, and what is it doing right now? The gardener wears his flowerpot and waters the seedling on his own head: `flesh guide gardener` prints his whole script.
  Read it whole before your first figure: a head from `blend`, a can held by `hand` and `reach`, a face that changes in the clip, drops, a plant that wilts, in 14,600 triangles.
- **Gloss all over.** `.cloth()` and `.skin()` on nearly everything. Only the eyes shine.

Animals. Trunk, neck, head, legs and tail in one `blend`, and one `.follow` with all their bones: the shoulder rolls under the skin, and nobody sees the shapes it began as.
Legs that are skins of their own, pushed into a body, look like a puppet's. From far away, give the skin a wavy outline. Up close, use `fur`.

```ts
import { ball, blend, fur, join, moving, tube, type Bone, type Point, type Shape } from "flesh";
const both = (s: Shape) => join(s, s.flip());
const leg = (z: number, back: number) => tube([[0.06, 0.5, z], [0.1, 0.3, z + back], [0.1, 0.13, z - back], [0.1, 0.03, z]], [0.1, 0.062, 0.04, 0.045], 20, { smooth: 4 });
const trunk = tube([[0, 0.5, -0.36], [0, 0.52, -0.2], [0, 0.5, 0.05], [0, 0.53, 0.28]], [0.1, 0.135, 0.14, 0.13], 32, { smooth: 5 });
const neck = tube([[0, 0.5, 0.22], [0, 0.64, 0.33], [0, 0.78, 0.42]], [0.14, 0.11, 0.1], 28, { smooth: 4 });
const head = ball(0.145, 32).scale(1.05, 0.9, 1).at(0, 0.83, 0.46);
const tail = tube([[0, 0.53, -0.32], [0, 0.56, -0.5], [0, 0.46, -0.68], [0, 0.4, -0.84]], [0.05, 0.085, 0.1, 0.012], 24, { smooth: 5 });
const bones: Record<string, Bone> = { Spine: { from: [0, 0.52, -0.3], to: [0, 0.52, 0.24] }, Neck: { on: "Spine", from: [0, 0.54, 0.26], to: [0, 0.78, 0.42] },
  Tail: { on: "Spine", from: [0, 0.53, -0.34], to: [0, 0.4, -0.84] } };
for (const [end, z] of [["Fore", 0.24], ["Hind", -0.26]] as const)
  for (const [side, x] of [["Left", 0.1], ["Right", -0.1]] as const) {
    bones[side + end] = { on: "Spine", from: [x, 0.48, z], to: [x, 0.27, z] };
    bones[`${side + end}Shin`] = { on: side + end, from: [x, 0.27, z], to: [x, 0.03, z] };
  }
const fox = blend(0.05, trunk, neck, head, tail, both(leg(0.24, -0.02)), both(leg(-0.26, 0.035)), { triangles: 6000 })
  .paint(([, y, z]) => (y < 0.2 ? "#4a2c22" : z < -0.74 ? "#fff1dc" : "#d9692b")).skin().follow(Object.keys(bones));   // then muzzle, ears and paws, blended in too
// Fur grows on the skin and takes its light.
const back = ([, y, z]: Point) => (y > 0.3 && z < 0.4 && y < 0.8 ? (z < -0.4 ? 0.13 : 0.075) : 0);   // long on the tail, none on the face, the ears and the feet
const coat = fur(fox, { long: back, color: ([, , z]) => (z < -0.74 ? ["#f4dfc2", "#fff6e6"] : ["#c85a22", "#ec8a45"]), flow: [0, -0.5, -1], triangles: 5000 }).follow(Object.keys(bones));
export default moving({ fox, coat }, { bones });
```

- `color` is the root's and the tip's, close together: a pale coat with dark roots looks dirty. Give the skin the root's colour. `long`, `color` and `flow` take a place too: a belly, stripes, a tail
  that curls. `flow` is the way the hair grows, from the nose to the tail and down.
- `where: (p) => …` says where it grows at all. Let `long` fall to 0 towards the face, so that the coat thins out and has no edge.
- `lift` is 0.3: 0.15 for a sleek horse, 0.6 for a kitten. A tuft takes 8 triangles, a cat 4000 and a bear 8000. Longer hair needs fewer.

An animal's eye is nearly all iris. White all around it is a frightened person's: `eye(0.05, { iris: "#e8901a", size: 0.9, white: "#2b1a12", open: 0.8, lean: 14 })` has a
dark rim instead, and a heavy brow over it makes an eagle. On a free-standing eye use `lid` to wrap
the back. Look behind it with `--from back`, then check the blink from the side.

**Check a bird with its wings folded.** At game size, the outer few feathers should still break the outline of
the body. Stagger their lengths, taper the ends and leave a sliver of sky between the last two tips. Let the
near wing stand clear of a bag or a folded cloak. Set a pale face against a darker head and keep the brightest
colour for the iris or beak. Try a slight tilt of the head so the gaze has a direction. Compare the folded pose
and the top of the wing beat from the same three-quarter view.

**Fold and spread the same wing.** Hang the forearm on the upper arm and the long outer feathers on the
forearm. Put each feather's pivot at its root. Build the open fan first, then turn the forearm back alongside
the body and close the gaps between the feathers. Keep a little space between their planes when folded.
For a beat, let the shoulder drive down first. In a one-second loop try
`const beat = timing([[0, 1], [0.42, -1], [1, 1]], { loop: true })`. Turn the upper arm by `45 * beat(t)`
degrees and the forearm by `30 * (beat(t - 0.08) - beat(t))` relative to it. The wrist trails the shoulder
through each change of direction. Fan the tips on the push and draw them closer on the way up.
Check the outline from above as well as from the side.

Feathers lie like tiles, in rows from the bottom up, each row half a feather on. The root sinks in and the tip stands off, so every one throws a shadow on the next. Large
and few on the back and the wings, small toward the neck, in two or three tones close together, and none on the face:

```ts
import { curve, join, plate, tube } from "flesh";
const breast = tube([[0, 0, 0], [0, 0.25, 0.02], [0, 0.6, 0.04], [0, 0.9, 0]], [0.2, 0.3, 0.27, 0.13], 40, { smooth: 5 }).color("#9c6226");
const feather = plate(curve([[0, 0.02], [0.085, 0], [0.074, -0.12], [0, -0.2], [-0.074, -0.12], [-0.085, 0]], 2, { closed: true }), 0.007)
  .move(([x, y, z]) => [x, y, z - 0.004 - y * 0.2]);   // the root sinks in, the tip stands off
const rows = Array.from({ length: 6 }, (_, r) => Array.from({ length: 12 }, (_, k) => {
  const turn = ((k + (r % 2) / 2) * Math.PI) / 6, tone = ["#c5873b", "#bd7d33", "#cc9145"][(k * 2 + r) % 3]!;
  return feather.scale(1.1 - r * 0.07).color(tone).onto(breast, [Math.sin(turn) * 0.3, 0.24 + r * 0.1, Math.cos(turn) * 0.3], (k % 2) * 0.004);   // neighbours never in one plane
})).flat();
const bird = join(breast, ...rows).skin();
export default { bird };
```

Hands. They end inside the sleeve, 8 hundredths of their size behind the wrist, and take `.skin()`, `.leather()` for gloves, and any colour:

```ts
import { hand, handOf, join, moving, person, rod } from "flesh";
const bones = person(1.2, { heads: 3 });
const left = hand(bones, "LeftHand");                                   // relaxed: the fingers a little bent
const right = hand(bones, "RightHand", { pose: { hold: 0.016 } });      // closed around a staff of that radius
const { at, radius } = handOf(right)[0]!.hold!;                         // the middle of the staff. It runs along the thumb's side, here Z
const staff = rod(1.3, radius).turn("x", 90).at(...at).wood().follow("RightHand");
const hands = join(left, right).color("#e8b48c").skin();
export default moving({ hands, staff }, { bones });
```

- Poses are `"open"`, `"relaxed"`, `"fist"`, `"point"` and `{ hold: radius }`, up to four tenths of the hand's size. A hand has four fingers and a thumb. `fingers: 3` is for a creature: on a person, a cartoon too, a finger is missed. `thick: 1.2` for a
  dwarf, `size` for another length than the bone's.
- Without bones, `hand(0.12)` is a left hand that long: the wrist at the origin, fingers to +X, palm down, thumb to +Z. `.flip()` makes the right one.
- `handOf(shape)` says for each hand in it, wherever it went: `side`, `palm`, `fingers`, `thumb`, `wrist`, `size` and `hold`. The build refuses a left hand on a right arm, and one turned
  more than 40 degrees away from its bone.

Hair. `hair` finds the skull under a head by itself, ears or not, and lays solid locks on it, with a few loose ones. Give it the head and what the hair falls over, both where they stand:

```ts
import { ball, hair, lock } from "flesh";
const head = ball(0.11).up(1.59), body = ball(0.2).scale(1, 2, 0.6).up(1.15);
const hairs = hair(head, { bangs: true, over: body, color: ["#4a2c1d", "#6f4429"] }).skin();   // long and straight, with a fringe
const strand = lock([[0.04, 1.69, 0.05], [0.09, 1.64, 0.08], [0.085, 1.52, 0.1]], { wide: 0.014, up: head }).skin();   // one of your own: its root goes into the rest
export default { head, body, hairs, strand };
```

- `bangs` is `true`, `"side"` or `"curtain"`, and `parting` `"none"`, `"left"`, `"middle"` or `"right"`. `length` goes from the root to the tip, in metres.
- Say `brow: 1.6`, how high the brows are, if the fringe ends too high or too low. `hairline` is how far above them the hair begins, and `nape` how far below them it ends.
- `volume` is how far it stands off, `locks` how many there are around, `loose` how many leave the mass, `ragged` how uneven the ends are, from 0 to 1. `shine` is the colour of a band
  of light around the crown, as comics draw it. `triangles: 4000` makes a light one: it has up to 12,000 otherwise.
- Bones: `.follow("Head")` for all that is short. Long hair gets two of its own down the back, and shares itself by height, so the skull's part stays stiff. Turn them a little after the
  head, and it sways late:

```ts
import { ball, hair, moving, person } from "flesh";
const head = ball(0.11).up(1.59).follow("Head"), hairs = hair(head);
const own = { Hair1: { on: "Head", from: [0, 1.5, -0.11], to: [0, 1.36, -0.13] }, Hair2: { on: "Hair1", to: [0, 1.2, -0.13] } } as const;   // beside person(1.7)'s
const swaying = hairs.follow(([, y, z]) => {
  const [low, end] = [z < 0 ? Math.min(Math.max((1.5 - y) / 0.12, 0), 1) : 0, Math.min(Math.max((1.38 - y) / 0.12, 0), 1)];   // what lies on the chest stays with the head
  return { Head: 1 - low, Hair1: low * (1 - end), Hair2: low * end };
});
const sway = { loop: true, Hair1: { 0: {}, 0.6: { turn: [0, 0, 5] }, 1.8: { turn: [0, 0, -5] }, 2.4: {} }, Hair2: { 0.2: {}, 0.8: { turn: [0, 0, 7] }, 2: { turn: [0, 0, -7] }, 2.4: {} } } as const;
export default moving({ head, swaying }, { bones: { ...person(1.7), ...own }, clips: { sway } });
```

A robed one, short. `reach` then takes the hands somewhere, and `look: "LeftHand"` the eyes:

```ts
import { moving, person, tube } from "flesh";
const bones = person(1.2, { heads: 3 });
const [arm, elbow, wrist] = [bones.LeftUpperArm.from, bones.LeftLowerArm.from, bones.LeftHand.from];
const robe = tube([[0, 0.8, 0], [0, 0.72, 0], [0, 0.46, 0], [0, 0.02, 0]], [[0.07, 0.07], [0.13, 0.1], [0.14, 0.14], [0.29, 0.26]], 44,
  { smooth: 4, hollow: 0.015, folds: { count: 11, depth: [0, 0, 0.03, 0.2] } }).follow(["Root", "Hips", "Spine", "Chest"]);
const sleeve = tube([[0.05, arm[1], 0], arm, elbow, wrist], [[0.07, 0.06, 0.07], [0.07, 0.06, 0.08], [0.06, 0.05, 0.08], [0.07, 0.05, 0.15]], 20,
  { smooth: 4, hollow: 0.012 }).follow(["Chest", "LeftUpperArm", "LeftLowerArm"]);
const beard = tube([[0, 0.9, 0.05], [0, 0.8, 0.1], [0, 0.54, 0.18]], [[0.13, 0.11], [0.15, 0.1], [0.008, 0.008]], 36,
  { smooth: 4, up: [0, 0, 1], folds: { count: 9, depth: 0.25, sharp: true } }).follow(["Head", "Chest"]);
export default moving({ robe, sleeve, beard }, { bones });
```

A cape, a cloak or a shawl is a skirt from the neck down without its front: folds that deepen toward the hem, and a wall that is cloth. One made of a few flat
rows is a board. `.turn("z", 14, [0, neck, 0])` before `.follow` lays it over one shoulder:

```ts
import { box, moving, person, tube } from "flesh";
const bones = person(1.75, { heads: 5.5 });
const neck = bones.Neck.from[1];
const cape = tube([[0, neck + 0.03, -0.01], [0, neck - 0.06, -0.02], [0, 1, -0.08], [0, 0.62, -0.15]], [[0.075, 0.075], [0.2, 0.13], [0.24, 0.13], [0.31, 0.16]], 64,
  { smooth: 4, hollow: 0.012, folds: { count: 9, depth: [0, 0.03, 0.2, 0.3] } }).cut(box(2, 2, 1).at(0, 1, 0.5)).cloth().follow(["Chest", "Spine", "Hips"]);
export default moving({ cape }, { bones });
```

### A grown person, true to life

Don't model a real face or body: `human` has them. It is one skin with a face, ears, fingers and toes, on the bones of `person()`, so the clips of one figure play on
it. You choose who it is, and make the clothes and the hair:

```ts
import { finish, human, join, moving, tube } from "flesh";
const who = human({ tall: 1.74, sex: "woman", age: 26, from: { europe: 1 }, face: { cheekbones: 0.4, jawOut: -0.2 }, mood: { browsDown: 0.3 }, morphs: ["blink"], hands: { left: { hold: 0.016 } } });
const skin = who.bare("Head", "Neck", "LeftHand", "RightHand").color("#d9a588").paint((p) => (who.lips(p) ? "#b5605a" : undefined), 1024).skin();
const brows = join(...[who.lines.brow.left, who.lines.brow.right].map((l) => tube(l, [[0.001, 0.0024], [0.0012, 0.0032], [0.0006, 0.0008]], 8, { smooth: 3 }))).color("#3b2417").follow("Head");
const jumper = who.wear(([x, y]) => y > 1 && Math.abs(x) < 0.66, { loose: 0.006 }).color("#1a1b1e").cloth();
const jacket = who.wear(([x, y, z]) => y > 1.08 && y < 1.47 && Math.abs(x) < 0.6 && !(z > 0 && Math.abs(x) < 0.04), { loose: 0.018, thick: 0.006, even: 14 }).color("#39404d").leather();
const trousers = who.wear(([x, y]) => y > 0.2 && y < 1.08 && Math.abs(x) < 0.3, { loose: ([, y]) => 0.012 + 0.016 * Math.max(0, 1 - y), even: 10 }).color("#6b6a58").cloth();
const boots = who.wear(([, y]) => y < 0.27, { loose: ([, y]) => (y > 0.12 ? 0.014 : 0.006), thick: 0.005, even: 6 }).move(([x, y, z]) => [x, Math.max(y, 0), z]).color("#2a2421").leather();
export default moving(finish({ skin, brows, jumper, jacket, trousers, boots, eyes: who.eyes({ iris: "#6b4423" }), lashes: who.lashes.color("#241812") }, 0.1), { bones: who.bones, clips: {
  idle: { loop: true, seconds: 3, pose: (t) => ({ LeftUpperArm: { turn: [0, 0, -72] }, RightUpperArm: { turn: [0, 0, 74] }, Chest: { turn: [1.5 * Math.sin(2 * Math.PI * t), 0, 0] } }) },
} });
```

- `bare(...bones)` is the skin that clothes leave open. Leave the rest out: it costs 27,000 triangles, and comes through cloth at a bend. `skin` is all of it.
- `wear(where, { loose, thick, even, cut })` is cloth around the body wherever `where` says so, in metres, with the arms straight out: `x` runs along a sleeve and `y`
  up a leg. It is hemmed at its edge and bends with the body. `loose` is how far it stands off, a number or a function of the place. `even: 20` hides every muscle, as a stiff jacket does. `cut:
  "skirt"` hangs around both legs. Trousers that are not tucked in are `cut: "straight"`: `who.wear(([x, y]) => y < 1.05 && Math.abs(x) < 0.3, { cut: "straight", loose: 0.02, even: 12 })`
  falls from the calf over the heel, and doesn't wrap the foot like a sock. Flatten a shoe's sole at the ground with `move`, as above.
  Lay one over another with more `loose`. Collars, pockets, belts, zips and soles are shapes of your own, laid on with `jacket.near(…)` and `onto`.
- `lines` are places on this very face: `brow`, `upperLid`, `lowerLid`, `lidFold`, `underEye`, `noseWing`, `nostril` and `underNose`, each with `left` and `right`, and
  `mouth`, `upperLip` and `lowerLip` from corner to
  corner. Draw brows, a lid line or a comic's ink there. `lips(p)` says whether a place is on the red of the lips.
- `sex` is `"woman"`, `"man"` or between 0 and 1, `age` 18 to 90, `muscle` and `weight` 0 to 1 with 0.5 as most have, `ideal: 1` longer legs and a smaller head. `from:
  { africa, asia, europe }` are shares.
- `face`, from -1 to 1. Head shapes from `headOval` through `headTriangle`, `chinPointed` and `earsPointed` start at 0. `headWidth`, `headHeight`, `headDepth`, `headBack`, `headFat`, `headOval`, `headRound`,
  `headSquare`, `headLong`, `headHeart`, `headDiamond`, `headTriangle`, `foreheadHeight`, `foreheadOut`, `foreheadRound`, `temples`, `browUp`, `browOut`, `browAngle`,
  `eyeSize`, `eyeUp`, `eyesApart`, `eyeOpen`, `eyeOpenInner`, `eyeOpenOuter`, `eyeInnerUp`, `eyeOuterUp`, `eyeInnerWide`, `eyeOuterWide`, `eyeFoldUp`, `eyeFoldRound`,
  `eyeFoldAngle`, `epicanthus`, `eyeBags`, `cheekbones`, `cheeks`, `cheeksUp`, `cheeksInner`, `noseWidth`, `noseHeight`, `noseDepth`, `noseUp`, `noseOut`, `noseBridge`,
  `noseMiddle`, `noseWings`, `nostrils`, `nostrilsUp`, `noseFlare`, `noseTipUp`, `noseTipWidth`, `noseBaseUp`, `noseHump`, `noseCurve`, `noseGreek`, `noseFull`,
  `mouthWidth`, `mouthHeight`, `mouthDepth`, `mouthUp`, `mouthOut`, `mouthCorners`, `upperLip`, `lowerLip`, `upperLipHeight`, `lowerLipHeight`, `upperLipWidth`,
  `lowerLipWidth`, `cupidsBow`, `cupidsBowWidth`, `philtrum`, `laughLines`, `dimples`, `chinWidth`, `chinHeight`, `chinOut`, `chinBones`, `chinCleft`, `chinPointed`,
  `jawOut`, `jawDrop`, `earSize`, `earsOut`, `earLobes`, `earsPointed`, `earsUp`, `earsTurn`.
- `build`, the same way: `neckWidth`, `neckDepth`, `neckLength`, `doubleChin`, `shoulders`, `chestWidth`, `chestDepth`, `torsoLength`, `chestMuscle`, `backMuscle`,
  `bust`, `waistUp`, `hipWidth`, `hipDepth`, `belly`, `bottom`, `upperArmLength`, `lowerArmLength`, `upperArmFat`, `lowerArmFat`, `upperArmMuscle`, `lowerArmMuscle`,
  `upperLegLength`, `lowerLegLength`, `upperLegFat`, `lowerLegFat`, `upperLegMuscle`, `lowerLegMuscle`, `handSize`, `fingerLength`, `fingerThick`, `footSize`,
  `footWidth`.
- `mood`, 0 to 1, is what the face does all the time, and `morphs` what a clip or a game can make it do. Expressions, by the names that game formats use: `happy`, `angry`,
  `sad`, `relaxed`, `surprised`, and `laugh`, `smirk`, `worried`, `annoyed`, `thinking`. Sounds: `aa` as in father, `ih` as in see, `ou` as in you, `ee` as in bed, `oh`, and `mbp` and `fv` for
  those letters. A sound goes on top of a feeling. `lookUp`, `lookDown`, `lookLeft`, `lookRight`, `blink`, `blinkLeft`, `blinkRight`. `morphs: "all"` takes these and your expressions. A talking head is about 1 MB with
  `--web --packed`, so name those you use. Ask for single movements by name. `squint`, `wide`, `browsUp`, `browsDown`, `browsInnerUp`, `browsOuterUp`, `smile`, `grin`, `bare`, `frown`, `pout`,
  `open`, `part`, `kiss`, `lipsForward`, `press`, `stretch`, `sneer`, `flare`, `upperLipUp`, `lowerLipDown`. `expressions: { welcome: { smile: 0.9, "browsUp.left": 0.5 } }` is one of your own, and `.left` or `.right` one half of the face.
- In a clip, `mood` moves the whole face at once, skin, eyes, lashes and teeth: `talk: { mood: { 0: {}, 0.2: { happy: 0.6, aa: 0.8 }, 0.4: { happy: 1 } } }`. Give the model `who.teeth` and `who.tongue` when
  the mouth opens, and paint what `inMouth(p)` says dark. Where a feeling half shuts the eyes, as `sad` and `lookDown` do, 0.7 of a blink shuts them.
- What you draw on the face rides on it: `brows.follow(skin)` takes the bones and morphs of the nearest skin. What stands off it says where it is rooted: `lash.follow(skin, (p) => root)`.
- `fingers: true` gives each finger three bones, `LeftThumb1` to `RightLittle3`, for a clip that closes a hand or points. `{ LeftIndex1: { turn: [0, 0, -65] } }` curls the left one, and `65` the right. Around y they spread: `{ LeftIndex1: { turn: [0, -10, 0] }, LeftLittle1: { turn: [0, 12, 0] } }`, and the other way round on the right.
- `hands`: `"relaxed"`, `"open"`, `"fist"`, `"point"` or `{ hold: radius }`, for both or as `{ left, right }`. `handOf(skin)` says where what it holds goes.

### Places for a game

`socket([0, 2, 0])` in the export is a named place where a game puts something: a lamp's light, the end of a barrel, a hat. It has no shape.
Without clips, too, `door.follow("hut")` and `socket([0, 1, 0]).follow("hut")` hang a part or a place on another part: whoever turns the hut, around its `.pivot`, takes them along.
`socket(place, out)` says which way its front looks. In a model that moves, `.follow("RightHand")` lets a bone or a part carry it:
`moving({ body, socket_grip: socket(bones.RightHand.to).follow("RightHand") }, { bones, clips })`.

## What makes it good

- Start with the outline. Enlarge what gives the thing its character, such as a mill's sails or an owl's brows.
  Let straight things lean, taper and bow. Give one detail a story, such as a hat worn too low.
- Choose a few broad shapes, some middle ones and a few small details where the eye should land. Leave quiet space around them.
- Round edges by a tenth to a third of their thickness. Sink parts into each other. Flush surfaces flicker in a game.
  Set one back by about a 400th of the model's size, 3 mm on a chair.
- Show how it works. Add a hinge pin, a latch and its catch. Hollow a cup, a chest or a helmet and look inside.
- Shape a foot as one form. Use `.move` or `blend` where the pieces it began as still show.
- Keep the shading and the detail consistent. Spend sides where curves show, about 12 for a finger, 16 for an arm and 24 for a head.
  Most props take 500 to 5,000 triangles.
- Choose three to five colours, one for accents. Save shine for eyes, a buckle or a wet stone.
  Keep dark metal above about `#4a4e57` and dark cloth above `#2a2a30` so their form shows.
- Bend a few round tongues of fire, pale at the heart. Paint warm light on the things that face them. A glow lights nothing nearby.
- Look from all four sides. Check the outline, the materials, the writing and everything the brief names.
  Use `--close` at the joins and where the eye goes first. Change what fails and look again.

## What a game gets

- One GLB in metres, Y up, front to +Z. Parts and groups are named nodes.
- `finish` makes one material called Paint. It has colour, a picture holding roughness, metal and shade, and one for bumps.
  Glass, glow, leaf cards and named materials keep their own. Pictures at 1024 take about 16 MB on the graphics card, at 2048 about 64 MB.
  Use `finish(model, 0.3, { size: 512 })` for small things.
- `flesh chair.ts --web` halves pictures from 1024 pixels up, writes sparse morphs and drops bumps that hardly show.
  For a close view, keep what matters in the script.

  ```ts
  import { box, finish } from "flesh";
  export const web = { half: false, bumps: true }; // or only one of them
  export default finish(box(1, 1, 1).stand().stone());
  ```
- `--packed` writes whole numbers and needs a loader with `KHR_mesh_quantization`. Find a part by its node. Its mesh can be in an unnamed child.
- **The tool's name** is in the file as `asset.generator`. `--unsigned` leaves it out.
- **No tangents.** Engines work them out when they load the file.
- **Clips** by name. `loop: true` is in the clip's `extras` as `loop`, for glTF has no word of its own for it: read it there, or turn looping on in the engine.
- **Places** made with `socket([x, y, z], [facing])` are empty nodes: export them under a name such as `socket_muzzle`, and `.follow("barrel")` hangs one on a part or a bone.
  Write the names in small letters, each once in the whole file, also in a kit, with a side at the end: `socket_steam_L`, `socket_curve_in`. Automodel checks these names.
- **No collision shapes and no simpler versions for far away.** Export a second, plain model from the same script if you need one: `{ hull: box(1, 2, 1) }`, or `shape.simplify(300)`.
