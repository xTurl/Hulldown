import { net } from 'electron';
import { equipmentTypes, perkIds, type Equipment, type Perk, type SetupIcons } from '../../shared/types/tank-setup';
import { wgConfiguration } from './wg-mode';

// From WG encyclopedia/provisions.image and crewskills.image_url.big_icon.
// Keep this version pinned to the checked assets. No URLs or player IDs come from the renderer.
const base = 'https://api.worldoftanks.eu/static/2.77.0/wot/encyclopedia/';
const devices: Record<Equipment, string> = {
  hardening: 'extraHealthReserve', rammer: 'rammer', stabilizer: 'aimingStabilizer',
  turbo: 'turbocharger', vents: 'improvedVentilation', aiming: 'improvedSights',
  optics: 'coatedOptics', vision: 'commandersView', exhaust: 'additionalInvisibilityDevice',
  binoculars: 'stereoscope', rotation: 'improvedRotationMechanism', drive: 'enhancedAimDrives',
};
const icons = [
  ...equipmentTypes.map(key => ({ key, path: 'artefact/' + devices[key] })),
  ...(Object.keys(perkIds) as Perk[]).map(key => ({ key, path: 'tankmen/skills/big/' + perkIds[key] })),
];
const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const maxBytes = 32 * 1024;
const loaded: SetupIcons = {};
let pending: Promise<SetupIcons> | undefined;
let retryAfter = 0;

async function getIcon(path: string, signal: AbortSignal) {
  // Use Chromium's HTTP cache without shipping the images or storing them in player data.
  const response = await net.fetch(base + path + '.png', { signal, redirect: 'error', credentials: 'omit' });
  if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'image/png' || !response.body) {
    await response.body?.cancel();
    return;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return;
    }
    chunks.push(value);
  }
  const bytes = Buffer.concat(chunks);
  if (size < 45 || !bytes.subarray(0, png.length).equals(png) ||
      bytes.readUInt32BE(16) > 96 || bytes.readUInt32BE(20) > 96) return;
  return 'data:image/png;base64,' + bytes.toString('base64');
}

export async function readSetupIcons(): Promise<SetupIcons> {
  if (pending) return pending;
  if (wgConfiguration === 'offline-qa' || Date.now() < retryAfter) return loaded;
  const queue = icons.filter(({ key }) => !loaded[key]);
  if (!queue.length) return loaded;
  const signal = AbortSignal.timeout(10_000);
  async function worker() {
    while (!signal.aborted) {
      const next = queue.shift();
      if (!next) return;
      const image = await getIcon(next.path, signal).catch(() => undefined);
      if (image) loaded[next.key] = image;
    }
  }
  pending = Promise.all(Array.from({ length: 5 }, worker)).then(() => loaded).finally(() => {
    retryAfter = Date.now() + 30_000;
    pending = undefined;
  });
  return pending;
}
