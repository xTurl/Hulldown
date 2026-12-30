use super::shot_results::impact_segments;
use std::collections::BTreeMap;

pub(super) type Ammo = Option<&'static str>;

// PC 2.3/2.4: shell kind is independent of the projectile effect index.
// In 2.4 the hit prefab can corroborate it. 2.3 sends 0xff instead.
fn kind(code: u8, prefab: u8) -> Ammo {
    match (code, prefab) {
        (0, 0 | 7 | 10 | 14 | 255) => Some("HEAT"),
        (1, 1 | 5 | 6 | 11 | 15 | 255) => Some("HE"),
        (2, 2 | 4 | 8 | 12 | 255) => Some("AP"),
        (4, 3 | 9 | 13 | 255) => Some("APCR"),
        _ => None,
    }
}

pub(super) fn tracer(b: &[u8]) -> Ammo {
    kind(b[23], b[22])
}

pub(super) fn direct(b: &[u8]) -> Ammo {
    let segments = impact_segments(b)?;
    let mut result = None;
    for point in segments.chunks_exact(16) {
        // The packed hit parameters contain the shell kind in the high
        // nibble, followed by the calibre. A secondary blast may omit both.
        if point[12..] == [0xff, 0, 0, 0] {
            continue;
        }
        if point[13..] == [0, 0, 0] {
            return None;
        }
        let ammo = kind(point[12] >> 4, b[b.len() - 12])?;
        if result.replace(ammo).is_some_and(|prev| prev != ammo) {
            return None;
        }
    }
    result
}

// showDamageFromExplosion has no hit segments. Only the known HE
// artillery effects in common/shot_effects.xml identify the shell here.
pub(super) fn explosion(effect: u8) -> Ammo {
    matches!(effect, 44 | 45 | 52 | 53).then_some("HE")
}

pub(super) type Health = (f32, i16, i16, u32, u8, Ammo);

#[derive(Default)]
pub(super) struct Incoming {
    hits: BTreeMap<(u32, u32), Vec<(u32, Ammo)>>,
    count: usize,
}

impl Incoming {
    pub fn hit(&mut self, time: f32, source: u32, damage: u32, ammo: Ammo) {
        if damage == 0 || source == 0 {
            return;
        }
        self.count += 1;
        if self.count <= 2048 {
            self.hits
                .entry((time.to_bits(), source))
                .or_default()
                .push((damage, ammo));
        }
    }

    pub fn attach(mut self, health: &mut [Health]) {
        for (time, before, after, source, reason, ammo) in health {
            let destroyed = *after < 0;
            *after = (*after).max(0);
            if self.count > 2048 || *reason != 0 || *after >= *before {
                continue;
            }
            // Match the exact client tick, attacker and HP loss. Two
            // barrels can fire in one tick. Never reuse an impact.
            let Some(hits) = self.hits.get_mut(&(time.to_bits(), *source)) else {
                continue;
            };
            let lost = (*before - *after) as u32;
            let mut candidates = hits
                .iter()
                .enumerate()
                .filter(|(_, (damage, _))| *damage == lost || (destroyed && *damage < lost));
            if let Some((i, _)) = candidates.next() {
                if candidates.next().is_none() {
                    *ammo = hits.swap_remove(i).1;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_all_four_kinds_even_when_the_visual_effect_is_shared() {
        for (code, prefab, name) in [(0, 0, "HEAT"), (1, 5, "HE"), (2, 2, "AP"), (4, 3, "APCR")] {
            let mut b = [0; 62];
            b[21..24].copy_from_slice(&[39, prefab, code]);
            assert_eq!(tracer(&b), Some(name));
            let mut hit = [0; 46];
            hit[16] = 1;
            hit[29] = (code << 4) | 4;
            hit[30..32].copy_from_slice(&1200u16.to_le_bytes());
            hit[33] = 39;
            hit[34] = prefab;
            assert_eq!(direct(&hit), Some(name));
            hit[34] = 255;
            assert_eq!(direct(&hit), Some(name));
        }
        assert_eq!(kind(4, 2), None);
        assert_eq!(kind(3, 255), None);
        assert_eq!(explosion(52), Some("HE"));
        assert_eq!(explosion(51), None);
    }

    #[test]
    fn skips_absent_secondary_parameters_but_rejects_conflicting_kinds() {
        let mut b = [0; 62];
        b[16] = 2;
        b[50] = 255;
        assert_eq!(direct(&b), None);
        b[29..33].copy_from_slice(&[0x13, 14, 6, 0]);
        b[45] = 255;
        assert_eq!(direct(&b), Some("HE"));
        b[45..49].copy_from_slice(&[0x24, 14, 6, 0]);
        assert_eq!(direct(&b), None);
        b[16] = 1;
        assert_eq!(direct(&b), None);
    }

    #[test]
    fn ambiguous_damage_keeps_the_hp_loss_without_a_shell_label() {
        let mut hits = Incoming::default();
        hits.hit(1., 8, 100, Some("AP"));
        hits.hit(1., 8, 100, Some("APCR"));
        hits.hit(2., 8, 50, Some("HE"));
        let mut hp = [(1., 200, 100, 8, 0, None), (2., 100, 0, 8, 0, None)];
        hits.attach(&mut hp);
        assert_eq!(hp, [(1., 200, 100, 8, 0, None), (2., 100, 0, 8, 0, None)]);
    }

    #[test]
    fn matches_salvos_and_destruction_without_borrowing_ammo_for_fire_or_other_hits() {
        let mut hits = Incoming::default();
        hits.hit(1., 8, 40, Some("AP"));
        hits.hit(1., 8, 60, Some("APCR"));
        hits.hit(2., 8, 30, Some("HE"));
        hits.hit(3., 9, 90, Some("HEAT"));
        let mut hp = [
            (1., 500, 440, 8, 0, None),
            (1., 440, 400, 8, 0, None),
            (1., 400, 360, 8, 0, None),
            (2., 360, 330, 8, 2, None),
            (2., 330, 300, 9, 0, None),
            (2.1, 300, 270, 8, 0, None),
            (3., 270, -13, 9, 0, None),
        ];
        hits.attach(&mut hp);
        assert_eq!(
            hp.map(|h| h.5),
            [
                Some("APCR"),
                Some("AP"),
                None,
                None,
                None,
                None,
                Some("HEAT")
            ]
        );
        assert_eq!(hp[6].2, 0);
    }
}
