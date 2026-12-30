use super::word;
use std::collections::BTreeMap;

// Hit effect and static vehicle component. A dynamic collision's network
// ID is not a component index and must never cross the reader boundary.
pub(super) type Point = (u8, Option<u8>);
type ShotResult = (usize, u32, u32, Option<(Vec<Point>, Option<u32>)>);
type Surface = (u8, [f32; 3]);

enum Endpoint {
    Open,
    Impact(Surface),
    Unknown,
}

struct Shell {
    index: usize,
    avatar: u32,
    effect: u16,
    kind: u8,
    caliber: u32,
    endpoint: Endpoint,
    fired: f32,
    stopped: bool,
    duplicate: bool,
}

// A direct impact carries the shooter but no projectile ID. Only join it
// to an unambiguous original projectile stop in the very same client tick.
#[derive(Default)]
struct Tick {
    stop: Option<u32>,
    impact: Option<(u32, u16, u32)>,
    points: Vec<Point>,
    feedback: Option<(u32, u32, u32)>,
    multiple_feedback: bool,
    hp: Option<(u32, i16, i16)>,
    ambiguous: bool,
}

#[derive(Default)]
pub(super) struct ShotResults {
    shells: BTreeMap<u32, Shell>,
    ticks: BTreeMap<u32, Tick>,
    overflow: bool,
}

fn short(b: &[u8], offset: usize) -> u16 {
    u16::from_le_bytes([b[offset], b[offset + 1]])
}

pub(super) fn impact_segments(b: &[u8]) -> Option<&[u8]> {
    let end = b.len();
    if !matches!(end, 46 | 62) || end != 30 + 16 * usize::from(b[16]) {
        return None;
    }
    Some(&b[17..end - 13])
}

// PC 2.3/2.4 direct impacts explicitly carry damage. Missing health
// updates alone are never evidence that a shell caused zero damage.
pub(super) fn zero_points(b: &[u8]) -> Option<Vec<Point>> {
    let segments = impact_segments(b)?;
    if word(b, b.len() - 11) != 0 {
        return None;
    }
    // Network ID, encoded segment and hit parameters. The segment's low
    // bytes hold the effect and component.
    Some(
        segments
            .chunks_exact(16)
            .map(|p| (p[4], (word(p, 0) == 0).then_some(p[5])))
            .collect(),
    )
}

impl ShotResults {
    // Called alongside the original (non-ricochet) tracer append.
    pub fn fire(&mut self, time: f32, index: usize, b: &[u8]) {
        let id = word(b, 16);
        if id != 0 {
            self.shells
                .entry(id)
                .and_modify(|s| s.duplicate = true)
                .or_insert(Shell {
                    index,
                    avatar: word(b, 0),
                    effect: short(b, 21),
                    kind: b[23],
                    caliber: word(b, 24),
                    endpoint: Endpoint::Open,
                    fired: time,
                    stopped: false,
                    duplicate: false,
                });
        }
    }

    pub fn observe(&mut self, time: f32, own: u32, b: &[u8]) {
        if self.overflow || b.len() < 12 || word(b, 8) as usize != b.len() - 12 {
            return;
        }
        let vehicle = word(b, 0);
        let key = time.to_bits();
        match (word(b, 4), b.len()) {
            // Avatar.explodeProjectile, PC 2.3 / 2.4. Unlike a vehicle
            // impact this event identifies both the shell and the surface.
            (56 | 67, 16..) => {
                let Some(shell) = self.shells.get_mut(&word(b, 12)) else {
                    return;
                };
                if vehicle != shell.avatar || shell.stopped {
                    return;
                }
                if !matches!(shell.endpoint, Endpoint::Open)
                    || !(0.0..=4.0).contains(&(time - shell.fired))
                    || b.len() < 53
                    || b.len() != 53 + 4 * usize::from(b[52])
                    || (word(b, 4) == 56) != (b[17] == 255)
                    || short(b, 16) != shell.effect
                    || b[19] != shell.kind
                    || word(b, 20) != shell.caliber
                {
                    shell.endpoint = Endpoint::Unknown;
                    return;
                }
                let point = [24, 28, 32].map(|i| f32::from_bits(word(b, i)));
                shell.endpoint = Endpoint::Impact((b[18], point));
            }
            // A deflection can reuse the original ID, even if a stop
            // packet is missing. Its final landing is not the first hit.
            (37, 62) if b[20] != 0 && word(b, 12) == own => {
                if let Some(shell) = self.shells.get_mut(&word(b, 16)) {
                    shell.endpoint = Endpoint::Unknown;
                }
            }
            (28, 28) => {
                let id = word(b, 12);
                let Some(shell) = self.shells.get_mut(&id) else {
                    return;
                };
                // A ricochet reuses the projectile ID. Only the first stop
                // can describe the original target.
                if shell.avatar != vehicle || shell.stopped {
                    return;
                }
                shell.stopped = true;
                if !(0.0..=4.0).contains(&(time - shell.fired)) {
                    return;
                }
                let tick = self.ticks.entry(key).or_default();
                tick.ambiguous |= tick.stop.replace(id).is_some();
            }
            (10, 46 | 62) if word(b, 12) == own && vehicle != own => {
                let end = b.len();
                let tick = self.ticks.entry(key).or_default();
                let impact = (vehicle, short(b, end - 13), word(b, end - 11));
                tick.ambiguous |=
                    end != 30 + 16 * usize::from(b[16]) || tick.impact.replace(impact).is_some();
                if !tick.ambiguous {
                    tick.points = zero_points(b).unwrap_or_default();
                }
            }
            (4, 22) if word(b, 16) == own && vehicle != own && b[20] == 0 => {
                let tick = self.ticks.entry(key).or_default();
                let hp = (vehicle, short(b, 14) as i16, short(b, 12) as i16);
                tick.ambiguous |= tick.hp.replace(hp).is_some();
            }
            // VEHICLE_HIT_FLAGS can confirm module damage. It cannot
            // establish which shell hit a vehicle on its own.
            (54, 22 | 31) if b.len() == 13 + 9 * usize::from(b[12]) => {
                const ALREADY_DEAD: u32 = 1 << 1;
                const DIRECT_PROJECTILE: u32 = 1 << 20;
                const DEFLECTED_PROJECTILE: u32 = 1 << 23;
                for entry in b[13..].chunks_exact(9) {
                    let flags = word(entry, 4);
                    if flags & ALREADY_DEAD != 0 {
                        self.ticks.entry(key).or_default().ambiguous = true;
                    } else if flags & (DIRECT_PROJECTILE | DEFLECTED_PROJECTILE)
                        == DIRECT_PROJECTILE
                    {
                        let tick = self.ticks.entry(key).or_default();
                        let info = (vehicle, word(entry, 0), flags);
                        tick.multiple_feedback |= tick.feedback.replace(info).is_some();
                    }
                }
            }
            _ => return,
        }
        self.overflow = self.ticks.len() > 4096;
    }

    // A null surface only identifies a tracer without a terminal packet.
    // The worker needs independent final hit counts before calling it a miss.
    pub fn endpoints(&self) -> Vec<(usize, Option<Surface>)> {
        if self.overflow {
            return Vec::new();
        }
        self.shells
            .values()
            .filter_map(|shell| {
                if shell.stopped || shell.duplicate {
                    return None;
                }
                match shell.endpoint {
                    Endpoint::Open => Some((shell.index, None)),
                    Endpoint::Impact(surface) if surface.1.iter().all(|v| v.is_finite()) => {
                        Some((shell.index, Some(surface)))
                    }
                    _ => None,
                }
            })
            .collect()
    }

    pub fn finish(self) -> Vec<ShotResult> {
        if self.overflow {
            return Vec::new();
        }
        self.ticks
            .into_values()
            .filter_map(|tick| {
                let shell = self.shells.get(&tick.stop?)?;
                let (target, effect, damage) = tick.impact?;
                if tick.ambiguous || shell.duplicate || shell.effect != effect || target == 0 {
                    return None;
                }
                let dealt = match tick.hp {
                    None if damage == 0 => 0,
                    Some((id, before, after))
                        if target == id && before > 0 && before > after && damage > 0 =>
                    {
                        // Negative health encodes destruction, including an ammo
                        // rack explosion. Count only the HP the target had left.
                        let lost = (before - after.max(0)) as u32;
                        if damage != lost && !(after < 0 && damage < lost) {
                            return None;
                        }
                        lost
                    }
                    _ => return None,
                };
                let flags = tick.feedback.and_then(|(avatar, victim, flags)| {
                    (!tick.multiple_feedback && avatar == shell.avatar && victim == target)
                        .then_some(flags)
                });
                let details = (dealt == 0).then_some((tick.points, flags));
                Some((shell.index, target, dealt, details))
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn method(vehicle: u32, kind: u32, size: usize) -> Vec<u8> {
        let mut b = vec![0; size];
        b[..4].copy_from_slice(&vehicle.to_le_bytes());
        b[4..8].copy_from_slice(&kind.to_le_bytes());
        b[8..12].copy_from_slice(&((size - 12) as u32).to_le_bytes());
        b
    }

    fn shell(id: u8) -> Vec<u8> {
        let mut b = method(90, 37, 62);
        b[12] = 1;
        b[16] = id;
        b[21] = 13;
        b
    }

    fn stop(id: u8) -> Vec<u8> {
        let mut b = method(90, 28, 28);
        b[12] = id;
        b
    }

    fn impact(target: u32, points: u8, damage: u32) -> Vec<u8> {
        let size = 30 + 16 * usize::from(points);
        let mut b = method(target, 10, size);
        b[12] = 1;
        b[16] = points;
        b[size - 13] = 13;
        b[size - 11..size - 7].copy_from_slice(&damage.to_le_bytes());
        b
    }

    fn hp(target: u32, after: i16) -> Vec<u8> {
        let mut b = method(target, 4, 22);
        b[12..14].copy_from_slice(&after.to_le_bytes());
        b[14..16].copy_from_slice(&600i16.to_le_bytes());
        b[16] = 1;
        b
    }

    #[test]
    fn incoming_zero_requires_explicit_zero_damage_and_complete_segments() {
        let mut hit = impact(1, 2, 0);
        hit[21] = 3;
        hit[22] = 2;
        hit[33] = 40;
        hit[37] = 1;
        assert_eq!(zero_points(&hit), Some(vec![(3, Some(2)), (1, None)]));
        assert_eq!(zero_points(&impact(1, 1, 1)), None);
        assert_eq!(zero_points(&impact(1, 0, 0)), None);
        hit[16] = 1;
        assert_eq!(zero_points(&hit), None);
    }

    fn surface(id: u8, material: u8) -> Vec<u8> {
        let mut b = method(90, 67, 53);
        b[12] = id;
        b[16] = 13;
        b[18] = material;
        b[24..28].copy_from_slice(&12.5f32.to_le_bytes());
        b
    }

    #[test]
    fn separates_open_tracers_and_surface_impacts_by_id_in_both_layouts() {
        let mut shots = ShotResults::default();
        shots.fire(1.0, 0, &shell(5));
        shots.fire(1.1, 1, &shell(6));
        shots.fire(1.2, 2, &shell(7));
        let mut obstacle = surface(6, 3);
        obstacle[8] = 45;
        obstacle[52] = 1;
        obstacle.extend([1, 2, 3, 4]);
        shots.observe(1.2, 1, &obstacle);
        shots.observe(1.3, 1, &surface(5, 0));
        assert_eq!(
            shots.endpoints(),
            [
                (0, Some((0, [12.5, 0., 0.]))),
                (1, Some((3, [12.5, 0., 0.]))),
                (2, None),
            ]
        );
        assert!(shots.finish().is_empty());

        let mut legacy = ShotResults::default();
        let mut tracer = shell(5);
        tracer[22] = 255;
        legacy.fire(1.0, 0, &tracer);
        let mut ground = surface(5, 1);
        ground[4] = 56;
        ground[17] = 255;
        legacy.observe(1.5, 1, &ground);
        assert_eq!(legacy.endpoints(), [(0, Some((1, [12.5, 0., 0.])))]);
    }

    #[test]
    fn never_labels_a_ricochet_stop_or_conflicting_surface_as_a_miss() {
        for variant in 0..11 {
            let mut shots = ShotResults::default();
            shots.fire(1.0, 0, &shell(5));
            let mut end = surface(5, 2);
            let mut t = 1.3;
            match variant {
                0 => shots.observe(1.1, 1, &stop(5)),
                1 => shots.fire(1.1, 1, &shell(5)),
                2 => shots.observe(1.2, 1, &end),
                3 => end[16] = 12,
                4 => end[19] = 4,
                5 => end[20] = 1,
                6 => end[52] = 1,
                7 => end[24..28].copy_from_slice(&f32::NAN.to_le_bytes()),
                8 => t = 6.,
                9 => {
                    let mut bounce = shell(5);
                    bounce[20] = 1;
                    shots.observe(1.2, 1, &bounce);
                }
                _ => end[4] = 56,
            }
            shots.observe(t, 1, &end);
            assert!(shots.endpoints().is_empty(), "variant {variant}");
        }
    }

    #[test]
    fn follows_projectile_ids_even_when_the_second_shot_hits_first() {
        let mut shots = ShotResults::default();
        shots.fire(1.0, 0, &shell(5));
        shots.fire(1.1, 1, &shell(8));
        shots.observe(1.2, 1, &stop(8));
        shots.observe(1.2, 1, &impact(17, 1, 0));
        shots.observe(1.3, 1, &hp(16, 300));
        shots.observe(1.3, 1, &impact(16, 2, 300));
        shots.observe(1.3, 1, &stop(5));
        assert_eq!(
            shots.finish(),
            [
                (1, 17, 0, Some((vec![(0, Some(0))], None))),
                (0, 16, 300, None)
            ]
        );
    }

    #[test]
    fn keeps_both_effects_and_only_static_parts_with_matching_module_feedback() {
        let mut shots = ShotResults::default();
        shots.fire(1.0, 0, &shell(5));
        shots.observe(1.2, 1, &stop(5));
        let mut feedback = method(90, 54, 22);
        feedback[12] = 1;
        feedback[13] = 17;
        feedback[17..21].copy_from_slice(&0x100d20u32.to_le_bytes());
        shots.observe(1.2, 1, &feedback);
        let mut hit = impact(17, 2, 0);
        hit[21] = 0;
        hit[22] = 0;
        hit[33] = 45; // a dynamic collision ID
        hit[37] = 3;
        hit[38] = 1;
        shots.observe(1.2, 1, &hit);
        assert_eq!(
            shots.finish(),
            [(
                0,
                17,
                0,
                Some((vec![(0, Some(0)), (3, None)], Some(0x100d20)))
            )]
        );
    }

    #[test]
    fn never_borrows_module_damage_from_another_shot() {
        for variant in 0..6 {
            let mut shots = ShotResults::default();
            shots.fire(1.0, 0, &shell(5));
            shots.observe(1.2, 1, &stop(5));
            let mut hit = impact(17, 1, 0);
            hit[21] = 1;
            hit[22] = 2;
            shots.observe(1.2, 1, &hit);
            let mut feedback = method(90, 54, 22);
            feedback[12] = 1;
            feedback[13] = 17;
            feedback[17..21].copy_from_slice(&0x100d00u32.to_le_bytes());
            let mut tick = 1.2;
            match variant {
                0 => feedback[0] = 91,
                1 => feedback[13] = 18,
                2 => tick = 1.3,
                3 => shots.observe(tick, 1, &feedback),
                4 => feedback[19] = 0x20, // explosion
                _ => feedback[19] = 0x90, // deflected projectile
            }
            shots.observe(tick, 1, &feedback);
            assert_eq!(
                shots.finish(),
                [(0, 17, 0, Some((vec![(1, Some(2))], None)))]
            );
        }
    }

    #[test]
    fn requires_a_unique_own_stop_and_matching_impact_in_the_same_tick() {
        for variant in 0..10 {
            let mut shots = ShotResults::default();
            shots.fire(1.0, 0, &shell(5));
            let mut hit = impact(16, 1, 300);
            let mut health = hp(16, 300);
            match variant {
                0 => hit[12] = 2,
                1 => hit[16] = 2,
                2 => hit[33] = 12,
                3 => health[0] = 17,
                4 => health[20] = 2,
                5 => health = hp(16, 200),
                6 => shots.observe(1.2, 1, &impact(17, 1, 0)),
                7 => shots.fire(1.1, 1, &shell(5)),
                8 => {
                    shots.fire(1.1, 1, &shell(8));
                    shots.observe(1.2, 1, &stop(8));
                }
                _ => shots.observe(1.1, 1, &stop(5)),
            }
            shots.observe(1.2, 1, &stop(5));
            shots.observe(1.2, 1, &hit);
            shots.observe(1.2, 1, &health);
            assert!(shots.finish().is_empty(), "variant {variant}");
        }
    }

    #[test]
    fn counts_remaining_hp_on_destruction_and_rejects_unconfirmed_contacts() {
        let mut shots = ShotResults::default();
        shots.fire(1.0, 0, &shell(5));
        shots.observe(1.2, 1, &stop(5));
        shots.observe(1.2, 1, &impact(16, 1, 400));
        shots.observe(1.2, 1, &hp(16, -29));
        shots.fire(2.0, 1, &shell(6));
        shots.observe(2.2, 1, &stop(6));
        shots.observe(2.2, 1, &impact(17, 1, 0));
        let mut feedback = method(90, 54, 22);
        feedback[12] = 1;
        feedback[13] = 17;
        feedback[17] = 0x12;
        shots.observe(2.2, 1, &feedback);
        assert_eq!(shots.finish(), [(0, 16, 600, None)]);
    }
}
