// The arena stores off-screen positions as changes to a roster property.
// Its slot order is independent of the order of IDs in the result JSON.
use super::{word, Tracks};
use std::collections::{BTreeMap, BTreeSet};

pub type Updates = BTreeMap<u32, Vec<(f32, Option<[i16; 2]>)>>;

struct Roster {
    component: [u8; 2],
    position: u8,
    slots: [Option<u32>; 30],
}

const UNSET: [u8; 4] = [0, 128, 0, 128];

fn roster(b: &[u8], own: u32, allies: &Tracks, enemies: &Tracks) -> Option<Roster> {
    if allies.len() != 14
        || enemies.len() != 15
        || !(26..=32768).contains(&b.len())
        || word(b, 0) as usize != b.len() - 4
        || b[6..9] != [0, 1, 1]
        || b[13] != 0
        || b[4..6] != b[16..18]
        || b[18] != 2
        || b[20..26] != [0, 0, 132, 130, 3, 30]
    {
        return None;
    }
    let position = match b[19] {
        120 => 0x90,             // 2.3
        123 | 124 | 126 => 0x94, // 2.4
        _ => return None,
    };
    let parent = u16::from_be_bytes([b[4], b[5]]);
    let table = u16::from_be_bytes([b[14], b[15]]);
    if parent.checked_add(1)? != table {
        return None;
    }
    let mut ids: BTreeSet<_> = allies.keys().chain(enemies.keys()).copied().collect();
    if !ids.insert(own) || ids.len() != 30 {
        return None;
    }
    // A row starts with a vehicle ID and ends with the initially unset
    // X/Z pair and a revision. Skip the variable-length vehicle details.
    let mut slots = [None; 30];
    let mut row = 26;
    for (index, slot) in slots.iter_mut().enumerate() {
        let id = word(b.get(row..row + 5)?, 0);
        if b[row + 4] != 1 || !ids.remove(&id) {
            return None;
        }
        if id != own {
            *slot = Some(id);
        }
        let end = if index == 29 {
            b.len()
        } else {
            (row + 128..=row + 1024)
                .take_while(|&n| n + 5 <= b.len())
                .find(|&n| b[n - 8..n - 4] == UNSET && b[n + 4] == 1 && ids.contains(&word(b, n)))?
        };
        if !(128..=1024).contains(&(end - row)) || b[end - 8..end - 4] != UNSET {
            return None;
        }
        row = end;
    }
    Some(Roster {
        component: table.checked_add(1)?.to_be_bytes(),
        position,
        slots,
    })
}

#[derive(Default)]
pub struct Minimap {
    roster: Option<Roster>,
    updates: Updates,
    inactive: BTreeMap<u32, f32>,
    count: usize,
    disabled: bool,
}

impl Minimap {
    pub fn init(&mut self, b: &[u8], own: u32, allies: &Tracks, enemies: &Tracks) {
        if self.disabled {
            return;
        }
        if let Some(table) = roster(b, own, allies, enemies) {
            if self.roster.is_some() {
                self.disable();
            } else {
                self.roster = Some(table);
            }
        }
    }

    fn disable(&mut self) {
        self.updates.clear();
        self.inactive.clear();
        self.disabled = true;
        self.roster = None;
    }

    pub fn update(&mut self, time: f32, b: &[u8]) {
        let Some(table) = &mut self.roster else {
            return;
        };
        if b.len() < 4 || word(b, 0) as usize != b.len() - 4 {
            self.disable();
            return;
        }
        // Batches may also contain unrelated component changes. A position
        // must be paired with the same slot's revision in the same batch.
        for (offset, field) in b.windows(7).enumerate().skip(4) {
            if field[..2] != table.component
                || field[2] != 2
                || field[4] < 0xc0
                || field[4] & 1 != 0
            {
                continue;
            }
            let slot = ((field[4] - 0xc0) / 2) as usize;
            let Some(id) = table.slots.get(slot).copied().flatten() else {
                continue;
            };
            let point = match (field[3], field[5]) {
                (3, 4) if field[6] == 0 => {
                    // Inactive slot. Do not follow a wreck in a recording
                    // without an end roster, or infer a death for coaching.
                    table.slots[slot] = None;
                    self.inactive.insert(id, time);
                    None
                }
                (6, property) if property == table.position => {
                    // A change of property 0x84 can precede this slot's
                    // revision. Never search ahead into another update.
                    let tail = &b[offset..];
                    let revision = if tail.len() >= 18
                        && tail[10..13] == field[..3]
                        && tail[13..16] == [4, field[4], 0x84]
                    {
                        18
                    } else {
                        10
                    };
                    if tail.len() < revision + 10
                        || tail[revision..revision + 5] != field[..5]
                        || tail[revision + 5] != property + 4
                    {
                        self.disable();
                        return;
                    }
                    let packed = word(tail, 6);
                    let x = packed as i16;
                    let z = (packed >> 16) as i16;
                    (x != i16::MIN && z != i16::MIN).then_some([x, z])
                }
                _ => continue,
            };
            if self.count >= 16384 {
                self.disable();
                return;
            }
            self.updates.entry(id).or_default().push((time, point));
            self.count += 1;
        }
    }

    pub fn finish(self) -> (Updates, BTreeMap<u32, f32>) {
        (self.updates, self.inactive)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn packet(payload: &[u8]) -> Vec<u8> {
        let mut b = (payload.len() as u32).to_le_bytes().to_vec();
        b.extend(payload);
        b
    }

    fn header(layout: u8) -> Vec<u8> {
        let mut b = vec![
            1, 254, 0, 1, 1, 7, 0, 0, 0, 0, 1, 255, 1, 254, 2, layout, 0, 0, 132, 130, 3, 30,
        ];
        // Enemy, ally, player, then the remaining IDs in a different order.
        for id in [16u32, 3, 1, 2].into_iter().chain(4..16).chain(17..31) {
            b.extend(id.to_le_bytes());
            b.push(1);
            b.resize(b.len() + 130 + id as usize, 0);
            b.extend(UNSET);
            b.extend([0; 4]);
        }
        packet(&b)
    }

    fn init(map: &mut Minimap, header: &[u8]) {
        let team = |ids: std::ops::Range<u32>| ids.map(|id| (id, Vec::new())).collect();
        map.init(header, 1, &team(2..16), &team(16..31));
    }

    fn change(slot: u8, property: u8, x: i16, z: i16) -> Vec<u8> {
        let mut b = vec![2, 0, 2, 6, slot, property];
        b.extend(x.to_le_bytes());
        b.extend(z.to_le_bytes());
        b.extend([2, 0, 2, 6, slot, property + 4, 1, 0, 0, 0]);
        b
    }

    #[test]
    fn joins_both_teams_without_the_player_and_clears_on_reentry_or_loss() {
        for (layout, property) in [(120, 0x90), (123, 0x94), (124, 0x94), (126, 0x94)] {
            let mut map = Minimap::default();
            init(&mut map, &header(layout));
            let ally = change(0xc2, property, -315, 124);
            let mut batch = change(0xc0, property, 2, 5);
            batch.extend(&ally);
            batch.extend(change(0xc4, property, 3, 4));
            map.update(2., &packet(&batch));
            map.update(4., &packet(&change(0xc2, property, i16::MIN, i16::MIN)));
            map.update(6., &packet(&ally));
            map.update(7., &packet(&[2, 0, 2, 3, 0xc2, 4, 0]));
            map.update(8., &packet(&ally));
            let (updates, inactive) = map.finish();
            assert_eq!(inactive, BTreeMap::from([(3, 7.)]));
            assert_eq!(updates.len(), 2);
            assert_eq!(updates[&16], [(2., Some([2, 5]))]);
            assert_eq!(
                updates[&3],
                [
                    (2., Some([-315, 124])),
                    (4., None),
                    (6., Some([-315, 124])),
                    (7., None),
                ]
            );
        }
    }

    #[test]
    fn separates_enemy_contact_resets_from_slot_deactivation() {
        let mut map = Minimap::default();
        init(&mut map, &header(123));
        let mut pos = change(0xc0, 0x94, -221, -12);
        pos.splice(10..10, [2, 0, 2, 4, 0xc0, 0x84, 2, 0]);
        map.update(2., &packet(&pos));
        map.update(5., &packet(&change(0xc0, 0x94, i16::MIN, i16::MIN)));
        map.update(8., &packet(&pos));
        map.update(10., &packet(&[2, 0, 2, 3, 0xc0, 4, 0]));
        map.update(12., &packet(&pos));
        let (updates, inactive) = map.finish();
        assert_eq!(
            updates[&16],
            [
                (2., Some([-221, -12])),
                (5., None),
                (8., Some([-221, -12])),
                (10., None)
            ]
        );
        assert_eq!(inactive, BTreeMap::from([(16, 10.)]));
    }

    #[test]
    fn requires_a_single_complete_roster_and_recognized_layout() {
        let good = header(124);
        let mut duplicate = good.clone();
        duplicate[26..30].copy_from_slice(&3u32.to_le_bytes());
        let mut foreign = good.clone();
        foreign[26..30].copy_from_slice(&90u32.to_le_bytes());
        for b in [
            duplicate,
            foreign,
            header(125),
            packet(&good[4..good.len() - 4]),
        ] {
            let mut map = Minimap::default();
            init(&mut map, &b);
            assert!(map.roster.is_none());
        }
        let mut map = Minimap::default();
        init(&mut map, &good);
        init(&mut map, &good);
        assert!(map.roster.is_none());
    }

    #[test]
    fn discards_bad_batches_and_never_uses_a_revision_as_coordinates() {
        let point = change(0xc2, 0x94, -30, -40);
        let mut wrong_slot = point.clone();
        wrong_slot[14] = 0xc6;
        for bad in [
            packet(&wrong_slot),
            packet(&point[..10]),
            packet(&point)[..22].to_vec(),
        ] {
            let mut map = Minimap::default();
            init(&mut map, &header(124));
            map.update(1., &packet(&point[10..]));
            assert!(map.updates.is_empty());
            map.update(2., &packet(&point));
            map.update(3., &bad);
            map.update(4., &packet(&point));
            assert!(map.finish().0.is_empty());
        }
    }
}
