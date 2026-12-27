# Build the engine: one WebAssembly file.
build:
    blood build door --target wasm32-unknown-unknown --emit cdylib -o flesh.wasm

# Everything the kernel promises, on this computer's own processor. Waits for memory first. On a busy
# computer the longest test needs more than the 30 seconds it gets otherwise.
test:
    BLOOD_TEST_TIMEOUT_MS=240000 node tools/room.ts blood test
