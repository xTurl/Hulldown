// One import-free WebAssembly instance per completed personal recording.
// The JS worker owns the instance lifetime and discards all memory on exit.
use std::collections::BTreeMap;
use wot_replay_parser::ReplayParser;

#[no_mangle]
pub fn reserve(len: usize) -> *mut u8 {
    if len == 0 || len > 16 * 1024 * 1024 {
        return std::ptr::null_mut();
    }
    let input = vec![0u8; len].into_boxed_slice();
    Box::leak(input).as_mut_ptr()
}

fn word(bytes: &[u8], i: usize) -> u32 {
    u32::from_le_bytes(bytes[i..i + 4].try_into().unwrap())
}

/// # Safety
/// Caller passes exactly the allocation just returned by reserve, once.
#[no_mangle]
pub unsafe fn read(ptr: *mut u8, len: usize, own: u32) -> u64 {
    let input = Vec::from_raw_parts(ptr, len, len);
    let Ok(replay) = ReplayParser::parse(input) else {
        return 0;
    };
    let start = replay.battle_start_time();
    if !start.is_finite() || !(0.0..=180.0).contains(&start) || own == 0 {
        return 0;
    }
    let mut positions = Vec::new();
    let mut shots = Vec::new();
    let mut fired = Vec::new();
    let mut hp = Vec::new();
    let mut latest = BTreeMap::new();
    let mut launches = Vec::new();
    let mut impacts = Vec::new();
    let mut complete = true;
    for (n, packet) in replay.packet_stream().enumerate() {
        let Ok(packet) = packet else { return 0 };
        if n >= 750_000 {
            return 0;
        }
        let t = packet.time() - start;
        if !t.is_finite() || !(-1.0..=1800.0).contains(&t) {
            continue;
        }
        let b = packet.payload();
        let f = |i| f32::from_bits(word(b, i));
        // PC 2.3 and 2.4. Keep a route only for the recording vehicle.
        match (packet.packet_type(), b.len()) {
            (10, 45) if word(b, 0) == own && word(b, 4) == 0 => {
                if positions.len() >= 24000 {
                    return 0;
                }
                positions.push([t, f(8), f(12), f(16)]);
            }
            (10, 45) if word(b, 4) == 0 => {
                if latest.len() >= 64 {
                    complete = false;
                } else {
                    latest.insert(word(b, 0), [t, f(8), f(12), f(16)]);
                }
            }
            (8, 15) if word(b, 0) == own && word(b, 4) == 1 && word(b, 8) == 3 => {
                if fired.len() >= 2048 {
                    return 0;
                }
                fired.push(t);
            }
            // Original tracer for the same shooter, excluding ricochets.
            (8, 62) if word(b, 4) == 37 && word(b, 8) == 50 && word(b, 12) == own && b[20] == 0 => {
                if shots.len() >= 2048 {
                    return 0;
                }
                shots.push([t, f(28), f(32), f(36), f(40), f(44), f(48)]);
            }
            (8, 22) if word(b, 0) == own && word(b, 4) == 4 && word(b, 8) == 10 => {
                if hp.len() >= 2048 {
                    return 0;
                }
                let old = (word(b, 12) >> 16) as i16;
                let new = word(b, 12) as i16;
                hp.push((t, old, new.max(0), word(b, 16), b[20]));
            }
            // Direct impact on the recording tank. Explosions use a different method.
            (8, 46 | 62)
                if word(b, 0) == own && word(b, 4) == 10 && word(b, 8) as usize == b.len() - 12 =>
            {
                if impacts.len() >= 2048 {
                    complete = false;
                } else {
                    impacts.push((t, word(b, 12)));
                }
            }
            (8, 62) if word(b, 4) == 37 && word(b, 8) == 50 && word(b, 12) != own => {
                let id = word(b, 12);
                if launches.len() >= 4096 {
                    complete = false;
                } else if id != 0 {
                    let ray = [t, f(28), f(32), f(36), f(40), f(44), f(48)];
                    launches.push((id, word(b, 16), b[20], ray, f(52), latest.get(&id).copied()));
                }
            }
            _ => {}
        }
    }
    // Drop unrelated projectiles before crossing the worker's WASM boundary.
    launches.retain(|(id, _, _, ray, _, _)| {
        complete
            && impacts
                .iter()
                .any(|(t, source)| id == source && (0.0..=4.0).contains(&(t - ray[0])))
    });
    if !complete {
        impacts.clear();
    }
    let Ok(result) = serde_json::to_vec(&(positions, shots, fired, hp, impacts, launches)) else {
        return 0;
    };
    let size = result.len() as u64;
    let data = Box::leak(result.into_boxed_slice());
    (size << 32) | data.as_ptr() as u64
}
