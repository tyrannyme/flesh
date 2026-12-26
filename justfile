# Build the engine: one WebAssembly file.
build:
    blood build modeler --target wasm32-unknown-unknown --emit cdylib -o modeler.wasm
