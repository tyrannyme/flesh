# Moving a Blender script

An old model keeps its finished GLB, which needs no script. Move the script only to change the model. The aim is the same model
in fewer lines, not the same lines in another language.

1. `flesh old.glb` draws the old model and prints its parts, their sizes, its materials and its clips. Look at it, and read its
   script once.
2. Write it new with the words in `flesh guide`, from those facts. Helpers, loops over vertices and node setups mostly
   disappear into one word.
3. `flesh model.ts --beside old.glb` draws yours above the old one at the same scale, and says how far apart they are and where most.
   Sizes should be within a hundredth where they matter to a game, such as a door that must fit a wall.
4. Keep the names a game may look for: of the parts, the materials, the bones and the clips.

## Where things are

Blender has Z up and the front toward −Y. Here Y is up and the front is +Z. A place `(x, y, z)` there is `[x, z, -y]` here. A
rotation `(rx, ry, rz)` there is `.turn("x", rx).turn("z", -ry).turn("y", rz)` here, in degrees, before the shape is moved into place.
Sizes swap the same way: width, depth, height become `box(width, height, depth)`.

`primitive_cube_add(size=1)` with a scale is `box` with that size. A cube without `size` is 2 m wide, so `scale` is half of it.
Blender's cylinders stand along Z, so they are `drum` or `rod`, upright here too, and `depth` is their height.

## Changing a finished model

For a repair, start with the GLB **before** the repair. Keep the parts that fit. For example, bore a hole through the middle
of a wheel and give the new surface the same material.

```ts
import { readFileSync } from "node:fs";
import { model, rod } from "flesh";

const parts = model(readFileSync(new URL("./old.glb", import.meta.url)));
const wheel = parts.wheel!;
const bore = rod(wheel.size[1] + 0.02, 0.03).at(...wheel.middle).of(wheel.materials[0]!);
export default { ...parts, wheel: wheel.cut(bore) };
```

The parts are already in place, in metres, with Y up. A GLB has triangles. To change the curve of a profile or the width of
a bevel, it is often easier to make that part again. `model` gives one pose. For movement, put back the hinges, parents,
bones and clips from the script. Check the seconds against the file. A key at 0.6 seconds can land at frame 14 of 24.

Keep a shared picture when the game uses it. Take the material from an old part and give each new corner its place with
`.uv`. For a gradient in the third of eight equal strips, use `.uv(([, y]) => [2.5 / 8, (y - low) / (high - low)])`.
Use the same `low` and `high` across pieces that meet. UVs start at the bottom left, as in Blender. Only flip the second
number if you read it straight from the GLB. The new GLB keeps the picture's wrap modes. The preview repeats the picture
outside the square.

## Word for word

| There | Here |
| --- | --- |
| cube, cylinder, cone, uv or ico sphere, torus | `box`, `drum`, `cone`, `ball`, `rock`, `ring` |
| a profile turned around Z, `catkit_profile_mesh` | `lathe` |
| a curve with a bevel depth, `catkit_sweep` | `tube` |
| a loft through rings, `catkit_loft` | `loft` |
| an outline pulled into depth, a solidified plane | `plate` |
| a text object | `text` |
| a mesh from vertices and faces | first ask what it is: mostly a `plate`, a `lathe` or a `loft`. Else `mesh(points, faces)` |
| Bevel modifier, `catkit_soften` | `.round(radius)` |
| Boolean modifier: difference, union, intersect | `.cut`, `.union`, `.keep` |
| triangulate, measure area or signed volume | `.triangulate()`, `.measure()` |
| Curve modifier, a patch shrunk onto a surface, nearest point | `.along(path)`, `.onto(shape, place)`, `shape.near(place)` |
| Subdivision; crease | `.subdivide(times, sharp)`, where `sharp` says by place which edges stay |
| Metaballs; joined parts smoothed over; Skin modifier | `blend(radius, a, b, …)` |
| Remesh, voxel; Smooth; Decimate | `.remesh(size)`, `.relax(times)`, `.simplify(triangles)` |
| Mirror, Array | `.mirror("x")`, `.row`, `.around`, `.corners` |
| join, parenting to an empty | `join`, or a list of parts: `{ body: { hull, mast } }` |
| shade smooth, shade flat, auto smooth | nothing: edges under 40 degrees are smooth. `.smooth()`, `.flat()`, `.smooth(degrees)` |
| Weighted Normal modifier | `.smooth(60).weighted()` after the last bend or bevel |
| moving vertices one by one | `.move(([x, y, z]) => [x, y, z])` |
| Principled BSDF | `.color`, then what it is made of: `.wood()`, `.stone()`, `.metal(rough)`, … |
| emission | `.glow(color, strength)` |
| a named material that a game recolours | `material(name, color)` and `.of(it)` |
| material slots, material index on a polygon | `shape.materials`, `.ofFaces((p, face) => …)` |
| a palette texture | `.of(atlas).uv(…)` to keep it, or `.color` with the same hex for plain colours |
| `catkit_detail_material`, noise and bump nodes, baking | `.wood()` and the like, then `finish(model, wear)` |
| painting by place, `catkit_paint_surface` | `.paint((p, here) => …, 1024)` |
| ambient occlusion baked into colours, dirt, edge wear | `finish` |
| an armature, weights, keyframes | `moving(parts, { bones, clips })` |
| `random.seed(3)` | `random(3)`: other numbers, so scattered things land elsewhere |
| `catkit_center()` | `.stand()`, or build it around the middle |

## What goes wrong

- If `--beside` finds a gap across a notch in a flat face, try `.triangulate()` on the part before comparing. A triangle
  fan from the first corner can run across the notch.
- A close match in size can hide a loose pin or two faces in one plane. Check the warnings and look at the joint with
  `--close`. Check a moving joint through the clip with `--at`.
- A script that fixes Blender's own trouble: applying transforms, cleaning doubles, recalculating normals, linking to a
  scene. None of it has a counterpart. Leave it out.
- Copying a rounded box as 98 points because the old script had them. Say `box(…).round(…)`.
- Keeping every small number of a script that searched for its look by hand. Keep the sizes that matter and choose the rest again.
- A model that was flat because textures were hard work there. If the old one is meant to look like wood, `.wood()` is one word.
