# Replay reader

The desktop build uses the checked-in `assets/replay-reader.wasm`. The app needs no Rust installation. Its single-use WebAssembly instance reads one recording from worker memory. It returns the recording vehicle's samples, tracers, fire notifications, HP changes and impacts, plus candidate launches for those impacts. Each candidate has at most one preceding shooter position. The worker verifies these events before returning a map. See the [data boundaries](../../docs/replay-evidence.md#movement-and-shot-locations).

Field four contains player HP changes as `[time, before, after, attacker, reason, ammo]`. The optional ammo label requires a shot-related loss and a unique impact or shell explosion with the same tick, attacker and damage. On destruction the shell can account for less than the remaining HP.

Field five contains direct impacts on the recording vehicle as `[time, attacker, zeroPoints, zeroAmmo]`. Only an explicit zero damage value with a matching segment count supplies one or two `[effect, component]` pairs. Otherwise `zeroPoints` is null. The worker checks the enemy roster and the player's HP sequence before adding these impacts to the timeline.

For the optional timeline, the worker supplies fourth and fifth arguments to `read`. Each is zero or a pointer to its own allocation of validated little-endian u32 vehicle IDs. The enemy list has 15 IDs (60 bytes) and the allied list excludes the player and has 14 IDs (56 bytes). Result fields seven and eight contain the corresponding position samples. The reader drops a layer on overflow (48,000 enemy samples or 32,000 allied samples).

Field nine holds optional gun bearings by vehicle ID, with key `0` for the player's route. Each array aligns with the vehicle's original samples before filtering. Values are whole degrees clockwise from north or `null` for a missing reading.

Field ten holds optional `[time, HP]` events for the two team lists. Vehicle creation and updates supply property 14. A departure or unknown creation prefix emits `null` for HP. Countdown readings take effect at time zero. The reader drops this layer above 4,096 events. Player HP uses the existing loss chain in field four.

Field eleven holds optional minimap changes for both team lists keyed by vehicle ID. Each entry is `[time, [x, z]]` in metres or `[time, null]` to clear the position. The reader matches a single packet 50 arena roster to the player and both team lists before reading packet 55 changes. Each position needs a paired revision for the same slot. The layer is limited to 16,384 changes. The worker gives detailed tracks priority and keeps stationary minimap positions until the property changes or the observation ends.

Field twelve holds optional enemy slot deactivation times. This ends the last-known marker even in one-block replays. Only the verified result can establish a destruction for team loss counts.

Field thirteen holds direct hit results as `[shot index, target vehicle ID, HP lost, details]`. The reader uses method 37 for original projectile IDs, 28 for their first stop, 10 for matching impacts and 4 for shot-related HP changes. Method 54 feedback with flag 0x02 vetoes contacts with destroyed vehicles. Only an unambiguous same-tick match can produce a result, and the layer is dropped above 4,096 ticks. The worker checks the target against the enemy roster and removes battle-local IDs.

Details are null for damaging hits. A zero-damage hit carries `[points, flags]` with one or two `[effect, component]` pairs from the encoded segments. A dynamic collision leaves the component null. Flags are optional and require a unique direct projectile result for the same avatar, target and tick. The worker translates these fields to display categories. Neither flags nor raw points reach the renderer.

Field fourteen contains one shell type per original player tracer in field two, including shots without a linked target. All ammo fields use `AP`, `APCR`, `HEAT`, `HE` or `null`. The reader uses the shell kind in method 37 and the packed hit parameters in method 10. Method 7 only identifies a limited set of HE splash effects. See [ammunition.rs](src/ammunition.rs).

Field fifteen contains `[shot index, surface]` entries for original projectiles. Avatar method 56 (2.3) or 67 (2.4) supplies `[effect material index, [x, y, z]]`. A null surface means there was no terminal packet for that projectile. A stop, ricochet, duplicate or conflicting terminal event excludes the projectile from this list. Only the worker can infer a miss after checking the final result and all confirmed hits.

If the serialized result exceeds 4 MiB, the reader drops minimap changes first, then team HP, bearings, allies and finally enemies as needed. The worker filters by vehicle lifetime and map bounds and removes local IDs before returning the observations.

To rebuild from the repository root with Rust and Cargo, install the WebAssembly target and build the locked dependency tree.

```sh
rustup target add wasm32-unknown-unknown
cargo test --manifest-path scripts/replay-reader/Cargo.toml --locked
CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS="--remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo -C link-arg=--max-memory=201326592" \
  cargo build --manifest-path scripts/replay-reader/Cargo.toml --release --locked --target wasm32-unknown-unknown
cp scripts/replay-reader/target/wasm32-unknown-unknown/release/hulldown_replay_reader.wasm assets/replay-reader.wasm
npm test -- battle-map replay-timeline replay-tracking replay-tactics replay-coach incoming-fire rock-models
```

The [source path mapping](https://doc.rust-lang.org/rustc/remap-source-paths.html) keeps the local Cargo cache path out of the binary. The checked-in reader was built with Arch Linux Rust 1.101.0 and the matching wasm32 standard library. Different toolchains can produce different bytes. Compare a clean rebuild with `cmp` before replacing a binary when no code has changed.

When updating dependencies, check the normal and proc-macro dependencies for this target and update [the bundled notices](../../assets/replay-reader-NOTICES.txt). Keep the 192 MiB memory ceiling and the import-free ABI. Rebuild the desktop package and run the installer smoke test after changes.
