# Reading an FBX

`readFbx` takes the bytes of one binary or ASCII FBX and returns a GLB in memory.
It accepts FBX 6.1 through 7.7, including compressed arrays and both byte orders.

```ts
import { readFbx } from "flesh/fbx";

const { bytes, clips, missingTextures, leftOut } = readFbx(input);
```

- `bytes` holds the GLB, with its pictures inside.
- `clips` lists the animation names in GLB order. Each take starts at zero seconds.
- `missingTextures` lists missing picture names once each, sorted.
- `leftOut` describes known losses such as discarded joint weights or collapsed faces.

## Pictures

An embedded picture takes precedence. For other pictures, supply a synchronous
`file(name, written)` function. The first argument is the basename. The second is the
original spelling, including directories and Windows backslashes, so two textures called
`wood.png` in different folders can be distinguished. Prefer the relative filename when
both forms are present. Match this hint against known files. Never open it directly.
Flesh opens no paths and asks once for each distinct spelling.

```ts
const pictures = new Map([["paint.png", paint]]);
const model = readFbx(input, { file: (name, written) => pictures.get(written) ?? pictures.get(name) });
```

The reader keeps PNGs that Flesh can read. It can also keep JPEG and WebP bytes
as supplied. WebP needs a viewer that supports `EXT_texture_webp`. For a GLB with
only PNGs, pass a synchronous `decode(bytes, mimeType)` returning
`{ width, height, pixels }` for the other formats. The pixels must be a
`Uint8Array` of RGBA8 at the original size, left to right from the top row.
The same callback can read a PNG that Flesh cannot decode.

## What carries over

- Meshes, hierarchy, units, axes, rotation pivots, geometry offsets and scale inheritance.
- Polygon material slots, normals, smoothing, UV sets, vertex colours and common
  colour, normal, emissive and occlusion maps. Material conversion approximates
  gloss and reflectivity. A separate opacity map is not merged into a colour map.
- Bind poses, the four strongest joint weights per vertex, and named blend shapes
  including in-between shapes. A vertex without weights follows the mesh.
- Animation of rigid parts, joints and blend shapes. Curves, rotations and layer
  blends are sampled at up to 120 regular samples per second plus original keys.
  Very fast motion and steps can differ between samples.

Bake constraints before export. Camera and light settings, procedural materials
and animation of arbitrary properties do not carry over. The first mesh and skin
connected to a model are used. A warped quad that fails planar triangulation
uses Flesh's triangulator. The reader counts and reports any zero-area triangles
dropped from those quads. An unreadable mesh or a file without meshes raises an
error. Split large files before import. The limits include 256 MiB of input,
80 MiB of GLB output, 64 million pixels per picture and 1.2 million corners per mesh.

## References

The binary reader follows the public [FBX binary file format specification](https://code.blender.org/2013/08/fbx-binary-file-format-specification/).
Pivot and inheritance calculations follow the Autodesk FBX SDK transformation
formula. The [ufbx reference](https://github.com/ufbx/ufbx/tree/v0.21.3) describes
cluster transforms, animation tangents and the two time bases.
Three's `ShapeUtils` uses [Earcut](https://github.com/mapbox/earcut) on the largest
projected plane. The output follows the [glTF 2.0 specification](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html).
