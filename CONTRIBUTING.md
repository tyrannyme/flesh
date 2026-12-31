# Contributing to Flesh

Flesh turns a script into a model that a game can use. An operation that can't do what was asked says so. It never returns a broken mesh.

## What fits

- A shape that comes out broken, or looks wrong, with the script that makes it. Such a report is worth a lot even without a fix.
- An error that didn't help. It should say which shape, why, and what to write instead.
- A word that many scripts would use. Say what people write today in its place.
- Faster or smaller, with the same bytes out.

A window, a viewer, sculpting, simulation and rendering for film are out of scope. For anything large, open an issue first.

**Never read, copy or translate Blender's source,** or a port of it, for a change to Flesh. Blender is under the GPL and Flesh under MIT. Papers, published maths, public documentation and what a program does when it runs are fine. Name the paper beside the code.

## Setup

You need Node 24, pnpm, Clang 16 or newer, and Blood 0.0.28. `.github/install-blood.sh` installs that version of Blood with its own installer. `blood guide` explains the language; read `blood guide traps` and `blood guide perf` before you change the kernel.

- `src/kernel`: geometry, GLB packing and pictures, in Blood. `call.blood` lists the operations.
- `src/door`: turns the kernel into one WebAssembly file.
- `src/ts`: what scripts see: words, types and errors. No geometry.
- `src/fuzz`: random cases for the kernel, and what judges them. `src/booleans`, `src/rounds` and `src/cases` run many of them.
- `tests`: tests of the words and the command, in TypeScript. The kernel's own tests are beside its code.
- `tools`: for development. `pack.ts` makes the folder that a release gives away, and `install.ts` installs your last commit.

[How it works](docs/how-it-works.md) says more. [AGENTS.md](AGENTS.md) has the rules for changing the code.

## The checks

CI runs these:

```sh
pnpm check
blood check
blood lint
blood build door --target wasm32-unknown-unknown --emit cdylib -o flesh.wasm
pnpm test
BLOOD_TEST_TIMEOUT_MS=240000 blood test
```

Build before `pnpm test`, which uses `flesh.wasm`. After a change to booleans or bevels, also run some random cases, a hundred thousand or so:

```sh
blood build booleans.main --release -o out/booleans && out/booleans 100000 1
blood build rounds.main --release -o out/rounds && out/rounds 100000 1
```

CI also builds the examples on Linux, macOS and Windows, and compares the files byte for byte.

## Pull requests

Say what changed and why. When behaviour changes, add a test. When a model looks different, show it before and after: `flesh new.ts --beside old.glb` draws both.

## Releases

Set the version in `package.json`, commit, and wait until CI has passed on `main`. Then push a matching tag such as `v0.2.0`. GitHub Actions builds and tests it once more and publishes the download.

## Security

Do not open a public issue for a vulnerability. See [SECURITY.md](SECURITY.md).

## Licence

By contributing, you agree that your contributions are licensed under the [MIT licence](LICENSE).
