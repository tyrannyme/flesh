# Build the engine: one WebAssembly file.
build:
    blood build door --target wasm32-unknown-unknown --emit cdylib -o modeler.wasm

# Everything the kernel promises, on this computer's own processor.
test:
    blood test
