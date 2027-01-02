import { createWriteStream, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { ZipFile } from 'yazl';
import { expect, it } from 'vitest';
import { localSetupIcons, readBattleIcons, readFieldIcons, readGameIcons, readTankThumbnails } from '../main/services/game-icons';
import { readTankPresentation } from '../main/services/tank-presentation';
import { pack as archive, packedXml } from './game-package-fixture';

function png(size: number) {
  const bytes = Buffer.alloc(56);
  bytes.write('89504e470d0a1a0a0000000d49484452', 'hex');
  bytes.writeUInt32BE(size, 16);
  bytes.writeUInt32BE(size, 20);
  return bytes;
}
const image = (size: number) => 'data:image/png;base64,' + png(size).toString('base64');

function installation() {
  const root = mkdtempSync(join(tmpdir(), 'hd-icons-'));
  const folder = join(root, 'res', 'packages');
  mkdirSync(folder, { recursive: true });
  async function pack(part: number, images: Record<string, Buffer>) {
    const zip = new ZipFile();
    const done = pipeline(zip.outputStream, createWriteStream(join(folder, 'gui-part' + part + '.pkg')));
    for (const [name, data] of Object.entries(images))
      zip.addBuffer(data, 'gui/maps/icons/' + name + '.png', { compress: false });
    zip.end();
    await done;
  }
  return { root, folder, replays: join(root, 'replays'), pack };
}

it('reads only known flags, mastery badges and valid presentation metadata from local game packages', async () => {
  const { root, replays, folder, pack } = installation();
  const flag = png(60);
  flag.writeUInt32BE(40, 20);
  try {
    await pack(1, {
      'flags/60x40/poland': flag, 'flags/60x40/france': png(60), 'flags/60x40/unknown': flag,
      'achievement/32x32/markOfMastery4': png(32), 'achievement/32x32/markOfMastery5': png(32),
    });
    writeFileSync(join(folder, 'scripts.pkg'), await archive({
      'scripts/item_defs/vehicles/germany/list.xml': packedXml({
        G04_PzVI_Tiger_I: { id: '02', level: 7, tags: 'HD heavyTank' },
        Invalid: { id: 8, level: 12 }, Missing: { level: 10 }, '../other': { id: 19, level: 3 },
      }),
      'scripts/item_defs/vehicles/usa/list.xml': Buffer.from('broken'),
      'scripts/item_defs/vehicles/poland/list.xml': packedXml({ Pl01_Test: { id: 256, level: '11', tags: 'event' } }),
    }));
    expect(readTankPresentation(replays)).toEqual({
      flags: { poland: 'data:image/png;base64,' + flag.toString('base64') }, mastery: { 4: image(32) },
      vehicles: [
        { key: 'germany-G04_PzVI_Tiger_I', tankId: 529, tier: 7, type: 'heavyTank' },
        { key: 'poland-Pl01_Test', tankId: 65681, tier: 11 },
      ],
    });
    expect(readTankPresentation(join(root, 'archive', 'replays'))).toEqual({ flags: {}, mastery: {}, vehicles: [] });
  } finally { rmSync(root, { force: true, recursive: true }); }
});

it('loads both field icon states, tolerates damaged packages and respects installation changes', async () => {
  const { root, replays, folder, pack } = installation();
  const field = 'vehPostProgression/actionItems/pairModifications/120x120/';
  try {
    await pack(1, {
      [field + 'improvedScope']: png(120), [field + 'unknown']: png(120),
      [field + 'improvedGunBreech']: Buffer.alloc(100),
      [field + 'improvedEnginePower']: Buffer.concat([png(120), Buffer.alloc(32768)]),
      [field + 'reinforcedStructure']: png(120),
    });
    writeFileSync(join(folder, 'gui-part2.pkg'), 'broken');
    await pack(4, { [field + 'improvedLightFilters']: png(120), [field + 'improvedScope_disabled']: png(120) });
    expect(readGameIcons(replays).size).toBe(4);
    expect(readGameIcons(replays).get('reinforcedStructure')).toBe(image(120));
    expect(readFieldIcons(replays)).toEqual({
      improvedScope: image(120), improvedScope_disabled: image(120), improvedLightFilters: image(120),
    });
    expect(readFieldIcons(join(root, 'other', 'replays'))).toEqual({});
    expect(readFieldIcons('')).toEqual({});
  } finally { rmSync(root, { force: true, recursive: true }); }
});

it('maps game images to guides, preferring large icons even when packages change in place', async () => {
  const { root, replays, pack } = installation();
  try {
    await pack(2, {
      'artefact/extraHealthReserve': png(48), 'tankmen/skills/big/repair': png(52),
      'tankmen/roles/24x24_new/gunner': png(24), 'quests/bonuses/big/rammer': png(80),
      'tankmen/skills/80x80/commander_eagleEye': png(52), 'artefact/unknown': png(48),
    });
    expect(localSetupIcons(replays)).toEqual({ hardening: image(48), Repairs: image(52), gunner: image(24), rammer: image(80) });
    await pack(3, {
      'quests/bonuses/big/extraHealthReserve': png(80), 'tankmen/skills/80x80/repair': png(80),
      'library/qualifiers/42x42/gunner': png(42), 'artefact/rammer': png(48),
      'quests/bonuses/big/modernizedTurbochargerRotationMechanism': png(80),
    });
    expect(readGameIcons(replays).size).toBe(5);
    expect(localSetupIcons(replays)).toEqual({ hardening: image(80), Repairs: image(80), gunner: image(42), rammer: image(80) });
    expect(readFieldIcons(replays)).toEqual({});
  } finally { rmSync(root, { force: true, recursive: true }); }
});

it('falls back for a single damaged icon and reloads a same-size repair in the same package', async () => {
  const { root, replays, folder, pack } = installation();
  try {
    await pack(1, {
      'quests/bonuses/big/rammer': png(80), 'artefact/rammer': png(48),
      'library/qualifiers/42x42/gunner': png(42),
    });
    const file = join(folder, 'gui-part1.pkg');
    const original = readFileSync(file);
    const damaged = Buffer.from(original);
    const start = damaged.indexOf(png(80));
    expect(start).toBeGreaterThan(0);
    // Keep the PNG header and dimensions intact so only the CRC detects the damage.
    damaged[start + 40] ^= 1;
    writeFileSync(file, damaged);
    utimesSync(file, 1700000000, 1700000000);
    expect(localSetupIcons(replays)).toEqual({ rammer: image(48), gunner: image(42) });

    writeFileSync(file, original);
    utimesSync(file, 1700000010, 1700000010);
    expect(localSetupIcons(replays)).toEqual({ rammer: image(80), gunner: image(42) });
  } finally { rmSync(root, { force: true, recursive: true }); }
});

it('reads bounded tank images across packages and refreshes missing and versioned models', async () => {
  const { root, replays, pack } = installation();
  const model = png(160);
  model.writeUInt32BE(100, 20);
  const other = Buffer.concat([model, Buffer.alloc(1)]);
  const uri = (data: Buffer) => 'data:image/png;base64,' + data.toString('base64');
  try {
    await pack(1, {
      'vehicle/uk-A': model, 'vehicle/uk-B': png(160), 'vehicle/uk-C': Buffer.alloc(66),
      'vehicle/uk-D': Buffer.concat([model, Buffer.alloc(48 * 1024)]), 'vehicle/uk-E': other,
      'vehicle/contour/uk-F': model,
    });
    const keys = ['uk-A_v2', 'uk-B', 'uk-C', 'uk-D', 'uk-F', 'uk-G', 'contour/uk-F'];
    expect(readTankThumbnails(replays, keys)).toEqual({ 'uk-A_v2': uri(model) });
    await pack(4, { 'vehicle/uk-G': model, 'vehicle/uk-A_v2': other });
    expect(readTankThumbnails(replays, keys)).toEqual({ 'uk-A_v2': uri(other), 'uk-G': uri(model) });
    expect(readTankThumbnails('', keys)).toEqual({});
    expect(readTankThumbnails(join(root, 'second', 'replays'), keys)).toEqual({});
  } finally { rmSync(root, { force: true, recursive: true }); }
});

it('resolves only the selected contour and known battle icons across game packages', async () => {
  const { root, replays, pack } = installation();
  try {
    const contour = png(24);
    contour.writeUInt32BE(62, 16);
    await pack(1, {
      'vehicle/contour/france-EBR': contour,
      'vehicle/contour/france-Wrong': png(32),
      'library/critical_damage/hit_ricochet': png(36),
      'library/critical_damage/hit_critical_track': png(36),
      'library/critical_damage/hit_blocked': png(24),
    });
    await pack(3, { 'vehParams/mechanics/shells/ARMOR_PIERCING_CR': png(24), 'achievement/32x32/markOfMastery2': png(32) });
    const expected = { ricochet: image(36), trackDamaged: image(36), APCR: image(24), markOfMastery2: image(32) };
    expect(readBattleIcons(replays, 'france-EBR')).toEqual({ ...expected, contour: 'data:image/png;base64,' + contour.toString('base64') });
    expect(readBattleIcons(replays, 'france-Wrong')).toEqual(expected);
    expect(readBattleIcons(replays, '../france-EBR')).toEqual(expected);
    expect(readBattleIcons('', 'france-EBR')).toEqual({});
  } finally { rmSync(root, { force: true, recursive: true }); }
});
