# Replay reader

The desktop build uses the checked-in `assets/replay-reader.wasm`. The app needs no Rust installation. Its single-use WebAssembly instance reads one recording from worker memory. It returns the recording vehicle's samples, tracers, fire notifications, HP changes and impacts, plus candidate launches for those impacts. Each candidate has at most one preceding shooter position. The worker verifies these events before returning a map. See the [data boundaries](../../docs/replay-evidence.md#movement-and-shot-locations).

To rebuild from the repository root with Rust and Cargo, install the WebAssembly target and build the locked dependency tree.

```sh
rustup target add wasm32-unknown-unknown
CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS="-C link-arg=--max-memory=201326592" \
  cargo build --manifest-path scripts/replay-reader/Cargo.toml --release --locked --target wasm32-unknown-unknown
cp scripts/replay-reader/target/wasm32-unknown-unknown/release/hulldown_replay_reader.wasm assets/replay-reader.wasm
npm test -- battle-map incoming-fire rock-models
```

When updating dependencies, check the normal and proc-macro dependencies for this target and update [the bundled notices](../../assets/replay-reader-NOTICES.txt). Keep the 192 MiB memory ceiling and the import-free ABI. Rebuild the desktop package and run the installer smoke test after changes.
