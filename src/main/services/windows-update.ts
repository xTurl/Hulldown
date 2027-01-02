import { app, autoUpdater } from 'electron';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { join, win32 } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import type { UpdateAction, UpdateInfo, UpdateProgress } from '../../shared/types';
import { diag } from './diagnostics';
import { releasesUrl } from './external-links';

declare const __UPDATE_PUBLIC_KEY__: string;
const publicKey = typeof __UPDATE_PUBLIC_KEY__ === 'string' ? __UPDATE_PUBLIC_KEY__ : '';
const maxPackage = 512 * 1024 * 1024;
const manifestName = 'Hulldown-update.json';
const packageName = (version: string) => 'hulldown-' + version + '-full.nupkg';
const manifestSchema = z.strictObject({
  version: z.string(), size: z.number().int().positive().max(maxPackage),
  sha256: z.string().regex(/^[a-f0-9]{64}$/), signature: z.string().regex(/^[A-Za-z0-9+/]{86}==$/),
});
type Manifest = z.infer<typeof manifestSchema>;
type Asset = { name: string; browser_download_url: string };

export function signedManifest(data: string, version: string, key: string): Manifest {
  const m = manifestSchema.parse(JSON.parse(data));
  const signer = createPublicKey({ format: 'der', type: 'spki', key: Buffer.from(key, 'base64') });
  const message = Buffer.from([packageName(version), m.size, m.sha256].join('\n'));
  if (version !== m.version || signer.asymmetricKeyType !== 'ed25519' ||
      !verify(null, message, signer, Buffer.from(m.signature, 'base64'))) throw Error('Invalid update signature');
  return m;
}

// Never take a URL, executable, package name or update directory from IPC.
export function windowsFeed(tag: string, assets: Asset[], version: string) {
  if (!publicKey || !app.isPackaged || process.platform !== 'win32' || process.arch !== 'x64' ||
      !/^\d+\.\d+\.\d+$/.test(version) || tag !== 'v' + version || process.windowsStore) return;
  const dir = win32.dirname(process.execPath);
  if (win32.basename(dir).toLowerCase() !== 'app-' + app.getVersion() ||
      !existsSync(win32.join(dir, '..', 'Update.exe'))) return;
  const base = releasesUrl + '/download/' + tag + '/';
  if ([manifestName, packageName(version)].every(name => assets.some(a =>
    a.name === name && a.browser_download_url.toLowerCase() === (base + name).toLowerCase()))) return base;
}

// GitHub redirects public release downloads to a short-lived asset URL.
async function* bytes(url: string, limit: number, signal: AbortSignal) {
  for (let redirects = 0; redirects < 4; redirects++) {
    const response = await fetch(url, { signal, redirect: 'manual', credentials: 'omit' });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      const next = new URL(response.headers.get('location') ?? '', url);
      if (next.protocol !== 'https:' || next.username || next.password || next.port ||
          !['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'].includes(next.hostname))
        throw Error('Unexpected release host');
      url = next.href;
      continue;
    }
    const length = Number(response.headers.get('content-length'));
    if (response.status !== 200 || !response.body || length > limit) {
      await response.body?.cancel();
      throw Error('Invalid update response');
    }
    let count = 0;
    for await (const chunk of response.body) {
      count += chunk.length;
      if (count > limit) throw Error('Oversized update');
      yield chunk;
    }
    return;
  }
  throw Error('Too many redirects');
}

type Staged = { dir: string; manifest: Manifest };
export async function verifyPackage({ dir, manifest }: Staged) {
  const name = packageName(manifest.version);
  const digest = createHash('sha256');
  // Squirrel's local RELEASES format also requires SHA-1.
  const legacy = createHash('sha1');
  let size = 0;
  for await (const chunk of createReadStream(join(dir, name))) {
    size += chunk.length;
    if (size > manifest.size) throw Error('Oversized package');
    digest.update(chunk);
    legacy.update(chunk);
  }
  if (size !== manifest.size || digest.digest('hex') !== manifest.sha256) throw Error('Invalid update package');
  return legacy.digest('hex').toUpperCase() + ' ' + name + ' ' + size;
}

async function download(base: string, version: string, signal: AbortSignal, progress: (p: UpdateProgress) => void) {
  const metadata = [];
  for await (const chunk of bytes(base + manifestName, 4096, signal)) metadata.push(chunk);
  const manifest = signedManifest(Buffer.concat(metadata).toString('utf8'), version, publicKey);
  const root = join(app.getPath('userData'), 'windows-updates');
  await mkdir(root, { recursive: true });
  // A crash or an ordinary exit before installation can leave a partial file.
  for (const old of await readdir(root, { withFileTypes: true })) {
    if (old.isDirectory() && /^stage-[a-zA-Z0-9]{6}$/.test(old.name))
      await rm(join(root, old.name), { recursive: true, force: true });
  }
  const dir = await mkdtemp(join(root, 'stage-'));
  const name = packageName(version);
  try {
    let received = 0, last = 0;
    const total = manifest.size;
    async function* source() {
      for await (const chunk of bytes(base + name, total, signal)) {
        received += chunk.length;
        if (Date.now() - last >= 120 || received === total) {
          progress({ phase: 'downloading', received, total });
          last = Date.now();
        }
        yield chunk;
      }
    }
    await pipeline(source(), createWriteStream(join(dir, name), { flags: 'wx' }), { signal });
    progress({ phase: 'verifying' });
    const staged = { dir, manifest };
    await verifyPackage(staged);
    signal.throwIfAborted();
    return staged;
  } catch (error) {
    await rm(dir, { force: true, recursive: true });
    throw error;
  }
}

async function install(staged: Staged) {
  // Recheck the file after the user chose when to restart. Generate the single
  // local feed entry ourselves so Squirrel cannot follow another download URL.
  const entry = await verifyPackage(staged);
  await writeFile(join(staged.dir, 'RELEASES'), entry, { flag: 'wx' });
  await new Promise<void>((resolve, reject) => {
    const clean = () => {
      autoUpdater.off('error', failed);
      autoUpdater.off('update-not-available', failed);
      autoUpdater.off('update-downloaded', complete);
    };
    function failed() { clean(); reject(Error('Squirrel update failed')); }
    function complete() { clean(); resolve(); }
    autoUpdater.once('error', failed);
    autoUpdater.once('update-not-available', failed);
    autoUpdater.once('update-downloaded', complete);
    try {
      autoUpdater.setFeedURL({ url: staged.dir });
      autoUpdater.checkForUpdates();
    } catch { failed(); }
  });
}

let offer: UpdateInfo | undefined;
let feed: string | undefined;
let staged: Staged | undefined;
let controller: AbortController | undefined;

export function currentUpdate() { return offer; }

export function offerWindowsUpdate(info: UpdateInfo, base: string) {
  if (!offer) {
    feed = base;
    offer = { ...info, progress: { phase: 'available' } };
  }
  return offer;
}

export function controlUpdate(action: UpdateAction, notify: (progress: UpdateProgress) => void) {
  if (!offer || !feed) return false;
  const info = offer;
  const set = (p: UpdateProgress) => {
    info.progress = p;
    notify(p);
  };
  if (action === 'cancel' && controller) {
    controller.abort();
    return true;
  }
  if (action === 'download' && !controller && !staged) {
    const active = controller = new AbortController();
    set({ phase: 'downloading', received: 0, total: 0 });
    const signal = AbortSignal.any([active.signal, AbortSignal.timeout(15 * 60_000)]);
    void download(feed, info.version, signal, set).then(result => {
      controller = undefined;
      staged = result;
      set({ phase: 'ready' });
      diag('network', 'update-verified', 'ok');
    }, () => {
      controller = undefined;
      set({ phase: active.signal.aborted ? 'available' : 'error' });
      diag('network', 'update-download', active.signal.aborted ? 'cancel' : 'error');
    });
    return true;
  }
  if (action === 'install' && staged && info.progress?.phase === 'ready') {
    const target = staged;
    set({ phase: 'installing' });
    void install(target).then(() => {
      diag('network', 'update-installed', 'ok');
      autoUpdater.quitAndInstall();
    }).catch(() => {
      staged = undefined;
      set({ phase: 'error' });
      diag('network', 'update-install', 'error');
    }).finally(() => rm(target.dir, { force: true, recursive: true }).catch(() => {}));
    return true;
  }
  return false;
}
