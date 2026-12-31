# Writing FBX

`writeFbx` takes a GLB in memory and returns a binary FBX 7.4 file. The caller supplies the bytes and saves the result.

```ts
import { writeFbx } from "flesh/fbx";

const { bytes, clips, leftOut, missingTextures } = writeFbx(glb);
```

- `clips` lists the names of the takes, sorted. Give `{ clip: "idle" }` to export only that take.
- `vertexColors` defaults to `"srgb"`. Give `"linear"` for readers that expect linear RGB. This affects vertex colours alone.
- `leftOut` names material maps that did not transfer, for example `Iron: metallic, roughness`.
- `missingTextures` lists unavailable pictures by basename, or by material and slot when no name is available. The writer never opens a path or URL.

PNG and JPEG travel inside the FBX. A PNG tint is applied in linear colour space. JPEG bytes stay unchanged and the tint stays on the material.
For other embedded images, supply `writeFbx(glb, { decode })`. The synchronous function `decode(bytes, mimeType)` returns
`{ width, height, pixels }`, with four bytes per pixel in a `Uint8Array`, red, green, blue, alpha. Flesh encodes the result as PNG.
The same bytes and the same decoder output give the same file. Object IDs follow scene traversal, embedded pictures have numbered basenames and the FBX file ID and creation time are fixed for compatibility with Unreal Interchange.

## What transfers

The active scene keeps its hierarchy, local pivots and named empty nodes, including sockets. One file unit is a metre. Y is up and +Z faces the viewer.
Triangles, strips and fans become triangles. The file keeps material slots, smoothing groups, split normals, UVs and vertex colours.
Skin clusters hold vertex weights and inverse binds. For a packed Flesh skin the shared grid is applied to the points and morph deltas so the bind pose is in metres.

Each clip has its own stack, layer and take. Rigid parts need no bones. Translation, rotation, scale and morph weights become curves.
The writer samples cubic splines and quaternion arcs adaptively and follows the nearest equivalent Euler angles across turns.
A stepped channel has an extra hold key up to half a millisecond before the change for readers that interpolate all keys linearly.
The loop flag is a custom property. Other game metadata does not transfer.

## Unreal Engine

Use Flesh 0.9.1 or later. Export again if the file came from an older version. The default Interchange importer
in Unreal Engine 5.8.4 for Linux rejected the older header. The fixed file ID and creation time match those
in a binary FBX 7.4 sample exported with Blender 4.5.

```sh
flesh convert cannon.glb fire.fbx --clip fire --linear-colors
flesh convert cannon.glb idle.fbx --clip idle --linear-colors
```

In a script use `writeFbx(glb, { clip: "fire", vertexColors: "linear" })`. Leave out `clip` for a static model.
The default import of our two-take file produced only the first animation and named it after the file.
Separate files gave both clips their own assets at the right lengths. Flesh chooses a standard frame rate
that puts the ends of the takes on whole frames when possible.

- The headless import kept scale, with glTF Y up becoming Unreal Z up in centimetres. A skinned figure,
  an articulated machine and a VRM-derived GLB kept their joints and weights. Unreal added bones for rigid
  child meshes and renamed some bones whose names differed only in case.
- Both the static and animated cannon kept their colour and normal textures. For a painted mesh, use a
  material that reads vertex colour. The linear option kept the colours in Unreal's render buffer within
  8-bit rounding in the figure and machine checks.
- Source normals matched. The default mesh build recalculated normals and tangents and reduced the static
  cannon's triangle count. To keep the authored shading, turn off normal recomputation and check the built
  mesh. Flesh leaves tangents to the reader. Give normal maps a UV layout with area on each triangle.

These checks used mesh and animation data, without a rendered viewport. Unity has not been checked.

## Limits

- The material is Phong. Metallic and roughness factors become reflection and shininess. Their packed texture, occlusion and material extension maps are omitted.
  Colour, emission and normal maps must use the same UV set and placement. Other UV layers remain on the mesh.
  Alpha cutoffs, double-sided rendering, unlit shading, tangents and sampler filtering can differ in the receiving program.
- Cameras, lights and physics are outside the mesh export. Expand GPU instances and decompress geometry before converting. Embed geometry buffers.
- A missing joint, a vertex without weights or a track with no target stops export. Give clips distinct names. Readers may split each take into actions per object.
- FBX 7.4 uses 32-bit file offsets. Arrays are packed with Node's zlib where that makes them smaller, so another version of Node can write other bytes for the same model. Material runs can repeat vertices. Split files approaching 4 GiB.

## Checking it

Run `node --test tests/fbx-write.test.ts` after building Flesh. The tests make their own GLBs and read the resulting FBX records.
For a check in another program, use a one-second clip on a two-metre box with its lower vertices bound to the root.
Bind the upper vertices to a joint one metre up, turn that joint 90 degrees around Z and raise the upper vertices by half a metre with a morph.
The top edge should finish at X = −1.5 m. Compare the packed and ordinary versions. A second clip can slide a separate rigid parent and turn its child.

The record layout follows the [public FBX binary format note](https://code.blender.org/2013/08/fbx-binary-file-format-specification/).
The [glTF 2.0 specification](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) defines accessors, skinning and interpolation.
See also [ufbx on deformations](https://ufbx.github.io/elements/deformers/) and the [FBX blend shape channel reference](https://help.autodesk.com/cloudhelp/2017/ENU/FBX-Developer-Help/cpp_ref/class_fbx_blend_shape_channel.html).
