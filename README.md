<p align="center"><img alt="Flesh race car diagram labelling the nose, cockpit, tail, exhaust and wheels." src=".github/banner.png" width="1280"></p>

# Flesh

Flesh makes 3D models from TypeScript. A script goes in, a GLB file and a picture of it come out. There is no window.

<p align="center">
  <a href="https://github.com/tyrannyme/flesh/actions/workflows/ci.yml"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/tyrannyme/flesh/ci.svg?variant=outline&amp;size=sm&amp;font=geist&amp;mode=dark"><img alt="CI status" src="https://shieldcn.dev/github/tyrannyme/flesh/ci.svg?variant=outline&amp;size=sm&amp;font=geist&amp;mode=light"></picture></a>
  <a href="https://github.com/anomalyco/blood"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/badge/written%20in-Blood-F81D3B.svg?variant=secondary&amp;size=sm&amp;font=geist&amp;mode=dark"><img alt="Written in Blood" src="https://shieldcn.dev/badge/written%20in-Blood-F81D3B.svg?variant=secondary&amp;size=sm&amp;font=geist&amp;mode=light"></picture></a>
  <a href="LICENSE"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/badge/license-MIT-71717A.svg?variant=secondary&amp;size=sm&amp;font=geist&amp;mode=dark"><img alt="MIT license" src="https://shieldcn.dev/badge/license-MIT-71717A.svg?variant=secondary&amp;size=sm&amp;font=geist&amp;mode=light"></picture></a>
</p>

```ts
import { box, finish, rod } from "flesh";

const seat = box(0.46, 0.05, 0.44).round(0.018).up(0.45).color("#8f5f3a").wood();
const legs = rod(0.445, 0.022).taper(1.4).under(seat, 0.02).corners(0.36, 0.34).color("#5d3c26").wood();
const back = box(0.46, 0.46, 0.04).round(0.018).tilt(-8).on(seat, 0.01).back(0.22).color("#8f5f3a").wood();

export default finish({ seat, legs, back }, 0.4);
```

`flesh chair.ts` writes `chair.glb`, which a game engine opens, and this picture:

<img alt="A wooden chair from the front, from the right, from the back and from above." src="docs/pictures/chair.png" width="960">

It is made for coding agents, which write the script, look at the picture and mend what is wrong, and for people who would rather write a chair than click one. It suits game props, kits and simple animated things.

It is free, it runs on your computer, and it never uses the network.

## More of what it makes

Each picture is what Flesh drew itself, from the script below it.

| | | | |
|---|---|---|---|
| <img alt="A bench that is half a watermelon, with a bitten slice for its back" src="docs/pictures/bench.png" width="230"> | <img alt="A toy cannon with a huge mouth and red wheels" src="docs/pictures/cannon.png" width="230"> | <img alt="A red racing car" src="docs/pictures/racer.png" width="230"> | <img alt="A gardener with a flowerpot for a hat, watering the plant in it" src="docs/pictures/gardener.png" width="230"> |
| [bench.ts](examples/bench.ts) | [cannon.ts](examples/cannon.ts), with two clips | [racer.ts](examples/racer.ts) | [gardener.ts](examples/gardener.ts), with bones and a clip |

[wall.ts](examples/wall.ts) is a kit, whose pieces a game puts together:

<img alt="A straight piece of garden wall, a corner, an end with a plant on it, and a gate" src="docs/pictures/wall.png" width="960">

## What it needs

- **[Node](https://nodejs.org) 24 or newer.** That is all. One download works on Linux, macOS and Windows, and takes less than 3 MB. No graphics card is needed.
- **A script.** Flesh has no viewer and no buttons. You see the model in its pictures, or wherever you open the GLB.

**It is young.** It was written in December 2026. The words in scripts may still change before 1.0, and another version may give another file for the same script, so keep the GLB you are happy with.

## Install

On Linux and macOS:

```sh
mkdir -p ~/.local/share ~/.local/bin
curl -fsSL https://github.com/tyrannyme/flesh/releases/latest/download/flesh.tar.gz | tar -xz -C ~/.local/share
ln -sf ~/.local/share/flesh/src/ts/main.ts ~/.local/bin/flesh
flesh --version
```

If your shell can't find `flesh`, `~/.local/bin` isn't in your `PATH`.

On Windows, in PowerShell, then open a new window:

```powershell
curl.exe -fsSLO https://github.com/tyrannyme/flesh/releases/latest/download/flesh.tar.gz
tar -xzf flesh.tar.gz -C $env:LOCALAPPDATA
[Environment]::SetEnvironmentVariable("Path", "$([Environment]::GetEnvironmentVariable('Path', 'User'));$env:LOCALAPPDATA\flesh", "User")
```

To update, delete the `flesh` folder and do the same again. To remove it, delete the folder and the link. Each [release](https://github.com/tyrannyme/flesh/releases) has a `checksums.txt` to check a download against.

## Use

```
flesh chair.ts               writes chair.glb and chair.png
flesh chair.ts --close seat  also draws one part close by
flesh cannon.ts --at fire    also draws six moments of a clip
flesh chair.ts --web         for a game that is downloaded: pictures at half their width
flesh chair.ts --psx         draws it as an old console showed it, near and in fog
flesh old.glb                shows and measures any finished GLB
flesh guide                  every word a script can use, with examples
flesh guide cannon           one of the examples
```

If an agent makes your models, tell it: *Run `flesh guide` first. After every build open the picture, and mend each line that starts with `!`.*

Each run prints the size of every part, and says what looks like a mistake: a part that hangs in the air, two surfaces in one place that will flicker, a shell that is inside out, an elbow that bends the wrong way.

A script can import other files and use everything in TypeScript. `Math.random` and the clock are refused, so that the same script always gives the same file, byte for byte. `random(7)` gives numbers by a seed.

For types in your editor, put this in the `tsconfig.json` beside your scripts, with the path of your own home folder:

```json
{
  "compilerOptions": {
    "module": "nodenext", "target": "esnext", "strict": true, "noEmit": true, "allowImportingTsExtensions": true, "skipLibCheck": true,
    "paths": { "flesh": ["/home/you/.local/share/flesh/src/ts/index.ts"] }
  }
}
```

## What it does

- **Shapes:** boxes, balls, tubes along a curve, lathes, lofts, plates from an outline, letters from any TrueType font.
- **Changing them:** union, cut and overlap, rounded and cut edges, soft blends as in clay, subdivision, remeshing, decimation, bending by any function you write.
- **Surfaces:** one word for wood, stone, metal, leather, cloth, glaze, skin, bark and leaves. `finish` paints the whole model into one picture, with grain, soft shade and as much wear as you say. You can also paint by place, tile a PNG or lay out an atlas by face. `psx` paints a model as an old console showed it, in one small picture with hard pixels.
- **Movement:** bones, weights, morphs and clips. Hands and limbs that know how a body bends.
- **Files:** GLB with textures, skeletons and clips, named parts, and named empty places for a game to put things. A script can change the shapes of a finished GLB or fit a new skeleton to them.

[The guide](docs/guide.md) has all of it. [How it works](docs/how-it-works.md) says what happens inside and which papers it follows.

## What it is weak at

- **People.** Hands are right, because the engine measures them, but faces are plain, and clothes and poses need work. A cartoon gardener comes out well. A person you would look at up close doesn't.
- **Hair and fur.** Hair is thick locks, and fur is soft tufts. There are no strands.
- **Realism.** Its surfaces are clean and a little cartoonish. There is no sculpting. Bring your own photos as PNG files.
- **Collision shapes and levels of detail.** It makes none. Your engine has to, or you write a second, simpler model.
- **Compressed files.** Textures are PNG, at 1024 or 2048 pixels, three for a finished model. The files are small, 0.6 to 4 MB. On the graphics card those pictures take about 16 or 64 MB unless your engine compresses them, so make small props with `finish(model, 0.3, { size: 512 })`.
- **Other formats.** It reads and writes GLB. It can also [read FBX](docs/fbx-read.md) and [write binary FBX](docs/fbx-write.md). It leaves out some material maps. For a `.blend` file, use the GLB beside it or export one from Blender. It does not read USD.

## How it compares with Blender

Blender does far more, and it is the better tool for anyone who works with a mouse, sculpts, simulates or renders film. If its Python is what you use it for, Flesh may do the same job in a download under 3 MB.

We measured one thing: how long a coding agent takes to make a model from the same short description, once with Flesh and once with Blender's Python. Each run was the first try, and each model went through the same automatic checks for game assets, those of [CatKit](https://github.com/tyrannyme/catkit).

| December 2026 | Flesh | Blender |
|---|---|---|
| Claude Opus 5.6, 6 models: median time | 4.1 min | 12.3 min |
| Claude Opus 5.6, 5 other models: median time | 5.1 min | 20.1 min |
| GPT-6.3 Astra, 10 models, 3 times each: median time | 3.7 min | 4.5 min |
| The same 30: passed the checks | 27 | 30 |

So one agent was about three times as fast, the other a little faster, and Blender's models failed the checks less often. We chose the descriptions, wrote the guide the agents read for Flesh, and tested only game props and figures, so try it on your own work before you believe it.

Blender is under the GPL. Flesh has none of its code: its source was never read for this, and contributors must not copy or translate it either. Flesh follows [papers, public documentation](docs/how-it-works.md#where-each-algorithm-comes-from) and what programs do when they run.

[Moving a Blender script](docs/moving.md) says how to write an old `bpy` script anew.

## Build it yourself

The engine is written in [Blood](https://github.com/anomalyco/blood), a language in early pre-alpha, and compiled to one WebAssembly file. You need Blood 0.0.28, Node 24 and pnpm.

```sh
git clone https://github.com/tyrannyme/flesh.git
cd flesh
pnpm install
blood build door --target wasm32-unknown-unknown --emit cdylib -o flesh.wasm
node src/ts/main.ts examples/chair.ts
```

`node tools/install.ts` installs your last commit as the `flesh` command.

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md) for what fits and the checks to run. Report suspected vulnerabilities as [SECURITY.md](SECURITY.md) describes, not in a public issue.

A script is a program: it can do on your computer whatever you can. Read one from a stranger before you run it.

## Licence

[MIT](LICENSE). What you make with Flesh is yours. The body that `human()` starts from is data of the [MakeHuman](https://static.makehumancommunity.org) project, released as [CC0](src/human/README.md). The built-in letters are [Lilita One](src/fonts/OFL.txt) by Juan Montoreano, under the SIL Open Font License.
