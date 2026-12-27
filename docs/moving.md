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
| Subdivision; crease | `.subdivide(times, sharp)`, where `sharp` says by place which edges stay |
| Metaballs; joined parts smoothed over; Skin modifier | `blend(radius, a, b, …)` |
| Remesh, voxel; Smooth; Decimate | `.remesh(size)`, `.relax(times)`, `.simplify(triangles)` |
| Mirror, Array | `.mirror("x")`, `.row`, `.around`, `.corners` |
| join, parenting to an empty | `join`, or a list of parts: `{ body: { hull, mast } }` |
| shade smooth, shade flat, auto smooth | nothing: edges under 40 degrees are smooth. `.smooth()`, `.flat()`, `.smooth(degrees)` |
| moving vertices one by one | `.move(([x, y, z]) => [x, y, z])` |
| Principled BSDF | `.color`, then what it is made of: `.wood()`, `.stone()`, `.metal(rough)`, … |
| emission | `.glow(color, strength)` |
| a named material that a game recolours | `material(name, color)` and `.of(it)` |
| a palette texture | `.color` with the same hex. Colours need no texture |
| `catkit_detail_material`, noise and bump nodes, baking | `.wood()` and the like, then `finish(model, wear)` |
| painting by place, `catkit_paint_surface` | `.paint((p, here) => …, 1024)` |
| ambient occlusion baked into colours, dirt, edge wear | `finish` |
| an armature, weights, keyframes | `moving(parts, { bones, clips })` |
| `random.seed(3)` | `random(3)`: other numbers, so scattered things land elsewhere |
| `catkit_center()` | `.stand()`, or build it around the middle |

## What goes wrong

- A script that fixes Blender's own trouble: applying transforms, cleaning doubles, recalculating normals, linking to a
  scene. None of it has a counterpart. Leave it out.
- Copying a rounded box as 98 points because the old script had them. Say `box(…).round(…)`.
- Keeping every small number of a script that searched for its look by hand. Keep the sizes that matter and choose the rest again.
- A model that was flat because textures were hard work there. If the old one is meant to look like wood, `.wood()` is one word.
