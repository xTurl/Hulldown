// One import-free WebAssembly instance per completed personal recording.
// The JS worker owns the instance lifetime and discards all memory on exit.
use std::collections::BTreeMap;
use wot_replay_parser::ReplayParser;

#[cfg_attr(target_arch = "wasm32", no_mangle)]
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

type Tracks = BTreeMap<u32, Vec<[f32; 3]>>;
type Bearings = BTreeMap<u32, Vec<Option<u16>>>;

#[derive(Default)]
struct Gun {
    update: Option<(f32, u16)>,
    last: Option<[f32; 3]>,
}

impl Gun {
    // PC 2.3/2.4 gunAnglesPacked: the upper ten bits describe yaw
    // relative to the hull. The lower six encode elevation.
    fn bearing(&mut self, point: [f32; 3], hull: f32) -> Option<u16> {
        let [time, x, z] = point;
        let continuous = self.last.replace(point).is_some_and(|[t, px, pz]| {
            let dt = time - t;
            (0.0..=0.35).contains(&dt) && (x - px).hypot(z - pz) <= 12.0 + 45.0 * dt
        });
        let (updated, packed) = self.update?;
        // A new sighting needs its own update. Either packet may come
        // first within one tick. Never carry a stale rotation over a gap.
        let age = time - updated;
        if !(0.0..=2.0).contains(&age) || (!continuous && age > 0.02) {
            self.update = None;
            return None;
        }
        if !(-std::f32::consts::PI..=std::f32::consts::PI).contains(&hull) {
            return None;
        }
        let relative = (packed >> 6) as f32 * (360.0 / 1024.0) - 180.0;
        Some(((hull.to_degrees() + relative).round() as i32).rem_euclid(360) as u16)
    }
}

fn tracks(ids: &[u8]) -> Tracks {
    ids.chunks_exact(4)
        .map(|id| (word(id, 0), Vec::new()))
        .collect()
}

fn sample(
    tracks: &mut Tracks,
    count: &mut usize,
    limit: usize,
    interval: f32,
    id: u32,
    p: [f32; 3],
) -> bool {
    let Some(track) = tracks.get_mut(&id) else {
        return false;
    };
    if p[0] >= 0.0 && track.last().is_none_or(|last| p[0] - last[0] >= interval) {
        if *count >= limit {
            tracks.clear();
            return false;
        }
        track.push(p);
        *count += 1;
        return true;
    }
    false
}

/// # Safety
/// Caller passes the recording allocation returned by reserve, once.
/// Non-null team pointers must be separate reserve allocations containing
/// 15 enemy or 14 allied vehicle IDs as little-endian u32 values.
#[cfg_attr(target_arch = "wasm32", no_mangle)]
pub unsafe fn read(
    ptr: *mut u8,
    len: usize,
    own: u32,
    enemies: *const u8,
    allies: *const u8,
) -> u64 {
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
    let mut contacts = if enemies.is_null() {
        Tracks::new()
    } else {
        tracks(std::slice::from_raw_parts(enemies, 60))
    };
    let mut teammates = if allies.is_null() {
        Tracks::new()
    } else {
        tracks(std::slice::from_raw_parts(allies, 56))
    };
    let mut contact_count = 0;
    let mut ally_count = 0;
    let mut guns: BTreeMap<u32, Gun> = contacts
        .keys()
        .chain(teammates.keys())
        .copied()
        .chain(std::iter::once(own))
        .map(|id| (id, Gun::default()))
        .collect();
    let mut bearings = Bearings::new();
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
        // PC 2.3 and 2.4. Keep the high-frequency route only for the player.
        match (packet.packet_type(), b.len()) {
            (7, 14) if word(b, 4) == 13 && word(b, 8) == 2 => {
                if let Some(gun) = guns.get_mut(&word(b, 0)) {
                    gun.update = Some((t, u16::from_le_bytes([b[12], b[13]])));
                }
            }
            (10, 45) if word(b, 0) == own && word(b, 4) == 0 => {
                if positions.len() >= 24000 {
                    return 0;
                }
                positions.push([t, f(8), f(12), f(16)]);
                let angle = guns
                    .get_mut(&own)
                    .and_then(|g| g.bearing([t, f(8), f(16)], f(32)));
                bearings.entry(0).or_default().push(angle);
            }
            (10, 45) if word(b, 4) == 0 => {
                let id = word(b, 0);
                if latest.len() >= 64 {
                    complete = false;
                } else {
                    latest.insert(id, [t, f(8), f(12), f(16)]);
                }
                // Sample recorded positions, never projectile origins. Drop
                // the optional layer on overflow without losing the route.
                let point = [t, f(8), f(16)];
                let angle = guns.get_mut(&id).and_then(|g| g.bearing(point, f(32)));
                if sample(&mut contacts, &mut contact_count, 48000, 0.2, id, point)
                    || sample(&mut teammates, &mut ally_count, 32000, 0.4, id, point)
                {
                    bearings.entry(id).or_default().push(angle);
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
    bearings.retain(|id, _| *id == 0 || contacts.contains_key(id) || teammates.contains_key(id));
    let encode = |enemies: &Tracks, allies: &Tracks, angles: Option<&Bearings>| {
        serde_json::to_vec(&(
            &positions, &shots, &fired, &hp, &impacts, &launches, enemies, allies, angles,
        ))
    };
    let Ok(mut result) = encode(&contacts, &teammates, Some(&bearings)) else {
        return 0;
    };
    // Keep the worker's existing 4 MiB output limit even on dense recordings.
    if result.len() > 4 * 1024 * 1024 {
        let Ok(base) = encode(&contacts, &teammates, None) else {
            return 0;
        };
        result = base;
    }
    if result.len() > 4 * 1024 * 1024 && !teammates.is_empty() {
        teammates.clear();
        let Ok(base) = encode(&contacts, &teammates, None) else {
            return 0;
        };
        result = base;
    }
    if result.len() > 4 * 1024 * 1024 && !contacts.is_empty() {
        contacts.clear();
        let Ok(base) = encode(&contacts, &teammates, None) else {
            return 0;
        };
        result = base;
    }
    let size = result.len() as u64;
    let data = Box::leak(result.into_boxed_slice());
    (size << 32) | data.as_ptr() as u64
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f32::consts::FRAC_PI_2;

    #[test]
    fn combines_hull_and_relative_yaw_ignoring_elevation() {
        let read = |yaw, raw| {
            Gun {
                update: Some((0.0, raw)),
                last: None,
            }
            .bearing([0.0; 3], yaw)
        };
        assert_eq!(read(0.0, 0x8000), Some(0));
        assert_eq!(read(0.0, 0x803f), Some(0));
        assert_eq!(read(FRAC_PI_2, 0x8000), Some(90));
        assert_eq!(read(-FRAC_PI_2, 0xc000), Some(0));
        assert_eq!(read(-FRAC_PI_2, 0x8000), Some(270));
        assert_eq!(read(0.0, 0), Some(180));
        assert_eq!(read(f32::NAN, 0), None);
        assert_eq!(read(4.0, 0), None);
    }

    #[test]
    fn requires_a_recent_update_on_the_same_track() {
        let mut gun = Gun::default();
        assert_eq!(gun.bearing([0.0; 3], 0.0), None);
        gun.update = Some((0.1, 0xc000));
        for n in 1..=21 {
            assert_eq!(gun.bearing([n as f32 / 10.0, 2.0, 0.0], 0.0), Some(90));
        }
        assert_eq!(gun.bearing([2.2, 2.0, 0.0], 0.0), None);
        gun.update = Some((2.3, 0x8000));
        assert_eq!(gun.bearing([2.3, 2.0, 0.0], 0.0), Some(0));
        assert_eq!(gun.bearing([2.8, 2.0, 0.0], 0.0), None);
        assert_eq!(gun.bearing([2.9, 2.0, 0.0], 0.0), None);
        gun.update = Some((3.0, 0x8000));
        assert_eq!(gun.bearing([3.0, 2.0, 0.0], 0.0), Some(0));
        assert_eq!(gun.bearing([3.1, 300.0, 0.0], 0.0), None);
    }
}
