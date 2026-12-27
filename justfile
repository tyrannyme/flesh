# Build the engine: one WebAssembly file.
build:
    blood build door --target wasm32-unknown-unknown --emit cdylib -o flesh.wasm

# Everything the kernel promises, on this computer's own processor. Waits for memory first.
test:
    node tools/room.ts blood test
