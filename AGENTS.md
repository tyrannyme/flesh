# Agent guidance

A 3D modeling engine: TypeScript scripts in, GLB and pictures out. Read `docs/how-it-works.md` first. To make a model rather than change the
engine, read `docs/guide.md` instead.

- `src/kernel` is the engine, in Blood: geometry, GLB packing, pictures. `call.blood` lists the operations. It keeps no
  state and reads no files.
- `src/door` turns it into one WebAssembly file. Nothing but the exports lives there.
- `src/ts` is what scripts see: words, types, errors. No geometry.
- `tools` is for development and never ships.

Run `just build` after a change to the kernel, `just test` for its tests, and `pnpm check` and `pnpm test` for the scripts. Read
`blood guide traps` and `blood guide perf` before writing Blood.

- `node tools/install.ts` puts the last commit in `~/.local/share/flesh` and `~/.local/bin/flesh`, for scripts in any folder. Install only
  what is tested.
- `node tools/room.ts COMMAND…` waits until a quarter of the memory is free, then runs the command. `just test` does so by itself.
- Blender is GPL. Never read, copy or translate its source, or a port of it. Use papers, published maths, its public
  documentation and what it does when it runs. Name the source of an algorithm beside it.
- Same script, same bytes. No hash order, clock, address or thread may reach a result.
- An operation that can't do what was asked says which shape, why, and what to write instead. It never returns a broken
  mesh.
- `V3`, `Mesh` and `Layer` are the kernel's words. Extend them there, not beside them.
- Checked `u64` maths is slow on WebAssembly: put `@overflow(wrap)` on hot loops, once they are tested without it.
- A function's name is shared by the whole kernel. Build and test what you committed (`git archive HEAD`), not only what is on
  disk: two pieces of work that are fine alone can clash.
- A new word goes into `docs/guide.md`, with the shortest example that shows it.
- Every tool gets its folders as arguments. Fixtures are small ones made in the test.
- Text is plain and exact. No hype, no apologies.
