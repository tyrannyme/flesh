# Writing FBX

`writeFbx` takes a GLB in memory and returns a binary FBX 7.4 file. The caller supplies the bytes and saves the result.

```ts
import { writeFbx } from "flesh/fbx";

const { bytes, clips, leftOut, missingTextures } = writeFbx(glb);
```

- `clips` lists the names of the takes, sorted.
- `leftOut` names material maps that did not transfer, for example `Iron: metallic, roughness`.
- `missingTextures` lists unavailable pictures by basename, or by material and slot when no name is available. The writer never opens a path or URL.

PNG and JPEG travel inside the FBX. A PNG tint is applied in linear colour space. JPEG bytes stay unchanged and the tint stays on the material.
For other embedded images, supply `writeFbx(glb, { decode })`. The synchronous function `decode(bytes, mimeType)` returns
`{ width, height, pixels }`, with four bytes per pixel in a `Uint8Array`, red, green, blue, alpha. Flesh encodes the result as PNG.
The same bytes and the same decoder output give the same file. Object IDs follow scene traversal, embedded pictures have numbered basenames and there is no timestamp.

## What transfers

The active scene keeps its hierarchy, local pivots and named empty nodes, including sockets. One file unit is a metre. Y is up and +Z faces the viewer.
Triangles, strips and fans become triangles. The file keeps material slots, smoothing groups, split normals, UVs and vertex colours.
Skin clusters hold vertex weights and inverse binds. For a packed Flesh skin the shared grid is applied to the points and morph deltas so the bind pose is in metres.

Each clip has its own stack, layer and take. Rigid parts need no bones. Translation, rotation, scale and morph weights become curves.
The writer samples cubic splines and quaternion arcs adaptively and follows the nearest equivalent Euler angles across turns.
A stepped channel has an extra hold key up to half a millisecond before the change for readers that interpolate all keys linearly.
The loop flag is a custom property. Other game metadata does not transfer.

## Limits

- The material is Phong. Metallic and roughness factors become reflection and shininess. Their packed texture, occlusion and material extension maps are omitted.
  Colour, emission and normal maps must use the same UV set and placement. Other UV layers remain on the mesh.
  Alpha cutoffs, double-sided rendering, unlit shading, tangents and sampler filtering can differ in the receiving program.
- Cameras, lights and physics are outside the mesh export. Expand GPU instances and decompress geometry before converting. Embed geometry buffers.
- A missing joint, a vertex without weights or a track with no target stops export. Give clips distinct names. Readers may split each take into actions per object.
- FBX 7.4 uses 32-bit file offsets. Arrays are uncompressed and material runs can repeat vertices. Split files approaching 4 GiB.

## Checking it

Run `node --test tests/fbx-write.test.ts` after building Flesh. The tests make their own GLBs and read the resulting FBX records.
For a check in another program, use a one-second clip on a two-metre box with its lower vertices bound to the root.
Bind the upper vertices to a joint one metre up, turn that joint 90 degrees around Z and raise the upper vertices by half a metre with a morph.
The top edge should finish at X = −1.5 m. Compare the packed and ordinary versions. A second clip can slide a separate rigid parent and turn its child.

The record layout follows the [public FBX binary format note](https://code.blender.org/2013/08/fbx-binary-file-format-specification/).
The [glTF 2.0 specification](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) defines accessors, skinning and interpolation.
See also [ufbx on deformations](https://ufbx.github.io/elements/deformers/) and the [FBX blend shape channel reference](https://help.autodesk.com/cloudhelp/2017/ENU/FBX-Developer-Help/cpp_ref/class_fbx_blend_shape_channel.html).
