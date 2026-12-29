# Replay reader

The desktop build uses the checked-in `assets/replay-reader.wasm`. The app needs no Rust installation. Its single-use WebAssembly instance reads one recording from worker memory. It returns the recording vehicle's samples, tracers, fire notifications, HP changes and impacts, plus candidate launches for those impacts. Each candidate has at most one preceding shooter position. The worker verifies these events before returning a map. See the [data boundaries](../../docs/replay-evidence.md#movement-and-shot-locations).

For the optional timeline, the worker supplies fourth and fifth arguments to `read`. Each is zero or a pointer to its own allocation of validated little-endian u32 vehicle IDs. The enemy list has 15 IDs (60 bytes) and the allied list excludes the player and has 14 IDs (56 bytes). Result fields seven and eight contain the corresponding position samples. The reader drops a layer on overflow (48,000 enemy samples or 32,000 allied samples).

Field nine holds optional gun bearings by vehicle ID, with key `0` for the player's route. Each array aligns with the vehicle's original samples before filtering. Values are whole degrees clockwise from north or `null` for a missing reading.

Field ten holds optional `[time, HP]` events for the two team lists. Vehicle creation and updates supply property 14. A departure or unknown creation prefix emits `null` for HP. Countdown readings take effect at time zero. The reader drops this layer above 4,096 events. Player HP uses the existing loss chain in field four.

If the serialized result exceeds 4 MiB, the reader drops team HP first, then bearings, allies and finally enemies as needed. The worker filters by vehicle lifetime and map bounds and removes local IDs before returning the observations.

To rebuild from the repository root with Rust and Cargo, install the WebAssembly target and build the locked dependency tree.

```sh
rustup target add wasm32-unknown-unknown
cargo test --manifest-path scripts/replay-reader/Cargo.toml --locked
CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS="-C link-arg=--max-memory=201326592" \
  cargo build --manifest-path scripts/replay-reader/Cargo.toml --release --locked --target wasm32-unknown-unknown
cp scripts/replay-reader/target/wasm32-unknown-unknown/release/hulldown_replay_reader.wasm assets/replay-reader.wasm
npm test -- battle-map replay-timeline replay-tracking replay-tactics replay-coach incoming-fire rock-models
```

When updating dependencies, check the normal and proc-macro dependencies for this target and update [the bundled notices](../../assets/replay-reader-NOTICES.txt). Keep the 192 MiB memory ceiling and the import-free ABI. Rebuild the desktop package and run the installer smoke test after changes.
