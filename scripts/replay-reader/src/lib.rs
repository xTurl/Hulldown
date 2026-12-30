// One import-free WebAssembly instance per completed personal recording.
// The JS worker owns the instance lifetime and discards all memory on exit.
use std::collections::BTreeMap;
use wot_replay_parser::ReplayParser;

mod ammunition;
mod minimap;
mod shot_results;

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
type Health = BTreeMap<u32, Vec<(f32, Option<i16>)>>;

// Two nominal 100 ms ticks can arrive slightly early. A strict 200 ms
// cutoff drops real updates and creates false losses of enemy contact.
const ENEMY_INTERVAL: f32 = 0.18;

// PC 2.3/2.4 vehicle creation. Read only the fixed-width prefix through
// property 14 (health). An unknown layout invalidates the previous sighting.
fn initial_health(b: &[u8]) -> Option<i16> {
    let properties = b.get(46..)?;
    if properties.len() != word(b, 42) as usize {
        return None;
    }
    let (&count, fields) = properties.split_first()?;
    let [1, _, rest @ ..] = fields else {
        return None;
    };
    let (rest, extra) = match rest {
        [4, _, rest @ ..] => (rest, 1),
        _ => (rest, 0),
    };
    let [5, _, rest @ ..] = rest else { return None };
    let (rest, extra) = match rest {
        [6, _, rest @ ..] => (rest, extra + 1),
        _ => (rest, extra),
    };
    match rest {
        [13, _, _, 14, lo, hi, ..] if count >= 4 + extra => Some(i16::from_le_bytes([*lo, *hi])),
        _ => None,
    }
}

fn health_event(kind: u32, b: &[u8]) -> Option<(u32, Option<i16>)> {
    let value = match (kind, b.len()) {
        (4, 4) => None, // entity left the client's view
        (5, 4..) => initial_health(b),
        (7, 14) if word(b, 4) == 14 && word(b, 8) == 2 => Some(i16::from_le_bytes([b[12], b[13]])),
        _ => return None,
    };
    Some((word(b, 0), value.map(|hp| hp.max(0))))
}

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
    let mut ammo = Vec::new();
    let mut incoming = ammunition::Incoming::default();
    let mut results = shot_results::ShotResults::default();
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
    let mut minimap = minimap::Minimap::default();
    let mut health = Health::new();
    let mut health_count = 0;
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
        if !t.is_finite() || !(-180.0..=1800.0).contains(&t) {
            continue;
        }
        let b = packet.payload();
        match packet.packet_type() {
            50 if t <= 0.0 => minimap.init(b, own, &teammates, &contacts),
            55 if t >= 0.0 => minimap.update(t, b),
            _ => {}
        }
        // Allies often enter during the countdown. Keep changes separate
        // from position sampling so a hit takes effect at its exact time.
        if let Some((id, value)) = health_event(packet.packet_type(), b) {
            if health_count <= 4096 && (contacts.contains_key(&id) || teammates.contains_key(&id)) {
                health_count += 1;
                if health_count > 4096 {
                    health.clear();
                } else {
                    health.entry(id).or_default().push((t.max(0.0), value));
                }
            }
        }
        if t < -1.0 {
            continue;
        }
        let f = |i| f32::from_bits(word(b, i));
        if packet.packet_type() == 8 {
            results.observe(t, own, b);
        }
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
                if sample(
                    &mut contacts,
                    &mut contact_count,
                    48000,
                    ENEMY_INTERVAL,
                    id,
                    point,
                ) || sample(&mut teammates, &mut ally_count, 32000, 0.4, id, point)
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
                results.fire(t, shots.len(), b);
                ammo.push(ammunition::tracer(b));
                shots.push([t, f(28), f(32), f(36), f(40), f(44), f(48)]);
            }
            (8, 22) if word(b, 0) == own && word(b, 4) == 4 && word(b, 8) == 10 => {
                if hp.len() >= 2048 {
                    return 0;
                }
                let old = (word(b, 12) >> 16) as i16;
                let new = word(b, 12) as i16;
                hp.push((t, old, new, word(b, 16), b[20], None));
            }
            // Splash can explain a loss, but never counts as a direct hit.
            (8, 35) if word(b, 0) == own && word(b, 4) == 7 && word(b, 8) == 23 => {
                incoming.hit(t, word(b, 12), word(b, 29), ammunition::explosion(b[28]));
            }
            // Direct impact on the recording tank. Explosions use a different method.
            (8, 46 | 62)
                if word(b, 0) == own && word(b, 4) == 10 && word(b, 8) as usize == b.len() - 12 =>
            {
                if impacts.len() >= 2048 {
                    complete = false;
                } else {
                    let source = word(b, 12);
                    let damage = word(b, b.len() - 11);
                    let kind = ammunition::direct(b);
                    incoming.hit(t, source, damage, kind);
                    let points = shot_results::zero_points(b);
                    let zero_ammo = if damage == 0 { kind } else { None };
                    impacts.push((t, source, points, zero_ammo));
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
                .any(|(t, source, _, _)| id == source && (0.0..=4.0).contains(&(t - ray[0])))
    });
    if !complete {
        impacts.clear();
    }
    bearings.retain(|id, _| *id == 0 || contacts.contains_key(id) || teammates.contains_key(id));
    health.retain(|id, _| contacts.contains_key(id) || teammates.contains_key(id));
    let (mut remote, mut inactive) = minimap.finish();
    remote.retain(|id, _| teammates.contains_key(id) || contacts.contains_key(id));
    inactive.retain(|id, _| contacts.contains_key(id));
    let endpoints = results.endpoints();
    let results = results.finish();
    incoming.attach(&mut hp);
    let encode = |enemies: &Tracks,
                  allies: &Tracks,
                  angles: Option<&Bearings>,
                  hp_tracks: Option<&Health>,
                  map_updates: Option<&minimap::Updates>| {
        serde_json::to_vec(&(
            &positions,
            &shots,
            &fired,
            &hp,
            &impacts,
            &launches,
            enemies,
            allies,
            angles,
            hp_tracks,
            map_updates,
            map_updates.map(|_| &inactive),
            &results,
            &ammo,
            &endpoints,
        ))
    };
    let Ok(mut result) = encode(
        &contacts,
        &teammates,
        Some(&bearings),
        Some(&health),
        Some(&remote),
    ) else {
        return 0;
    };
    // Keep the worker's existing 4 MiB output limit even on dense recordings.
    if result.len() > 4 * 1024 * 1024 {
        let Ok(base) = encode(&contacts, &teammates, Some(&bearings), Some(&health), None) else {
            return 0;
        };
        result = base;
    }
    if result.len() > 4 * 1024 * 1024 {
        let Ok(base) = encode(&contacts, &teammates, Some(&bearings), None, None) else {
            return 0;
        };
        result = base;
    }
    if result.len() > 4 * 1024 * 1024 {
        let Ok(base) = encode(&contacts, &teammates, None, None, None) else {
            return 0;
        };
        result = base;
    }
    if result.len() > 4 * 1024 * 1024 && !teammates.is_empty() {
        teammates.clear();
        let Ok(base) = encode(&contacts, &teammates, None, None, None) else {
            return 0;
        };
        result = base;
    }
    if result.len() > 4 * 1024 * 1024 && !contacts.is_empty() {
        contacts.clear();
        let Ok(base) = encode(&contacts, &teammates, None, None, None) else {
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
    fn keeps_early_enemy_updates_without_manufacturing_points_across_gaps() {
        let mut contacts = tracks(&3u32.to_le_bytes());
        let mut count = 0;
        for time in [0., 0.1, 0.195, 0.4, 1.1] {
            sample(
                &mut contacts,
                &mut count,
                10,
                ENEMY_INTERVAL,
                3,
                [time, 1., 2.],
            );
        }
        assert_eq!(
            contacts[&3].iter().map(|p| p[0]).collect::<Vec<_>>(),
            [0., 0.195, 0.4, 1.1]
        );
    }

    #[test]
    fn reads_health_on_entry_and_resets_unknown_layouts() {
        for extra in [vec![], vec![4, 2], vec![6, 3], vec![4, 2, 6, 3]] {
            let mut b = vec![0; 46];
            b[0] = 7;
            b.extend([4 + extra.len() as u8 / 2, 1, 0]);
            if extra.contains(&4) {
                b.extend([4, 2]);
            }
            b.extend([5, 1]);
            if extra.contains(&6) {
                b.extend([6, 3]);
            }
            b.extend([13, 1, 128, 14, 0x58, 2]);
            b[42] = (b.len() - 46) as u8;
            assert_eq!(health_event(5, &b), Some((7, Some(600))));
            for i in 0..b.len() {
                assert_eq!(initial_health(&b[..i]), None);
            }
            b[47] = 2;
            assert_eq!(health_event(5, &b), Some((7, None)));
        }
    }

    #[test]
    fn distinguishes_health_updates_from_gun_angles_and_departures() {
        let mut b = [7, 0, 0, 0, 14, 0, 0, 0, 2, 0, 0, 0, 12, 1];
        assert_eq!(health_event(7, &b), Some((7, Some(268))));
        b[13] = 255;
        assert_eq!(health_event(7, &b), Some((7, Some(0))));
        b[4] = 13;
        assert_eq!(health_event(7, &b), None);
        assert_eq!(health_event(4, &b[..4]), Some((7, None)));
    }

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
