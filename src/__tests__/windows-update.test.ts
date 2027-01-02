import { EventEmitter } from 'node:events';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { updateArgs } from '../main/ipc/validators';
import type { UpdateProgress } from '../shared/types';

const squirrel = Object.assign(new EventEmitter(), {
  setFeedURL: vi.fn(), checkForUpdates: vi.fn(), quitAndInstall: vi.fn(),
});
let home: string;
vi.mock('electron', () => ({
  app: { getPath: () => home, getVersion: () => '1.0.0', isPackaged: true },
  autoUpdater: squirrel,
}));
vi.mock('node:fs', async importOriginal => ({
  ...await importOriginal<typeof import('node:fs')>(),
  existsSync: (path: string) => path === 'C:\\Test\\Update.exe',
}));
vi.mock('../main/services/diagnostics', () => ({ diag: vi.fn() }));

const pair = generateKeyPairSync('ed25519');
const publicKey = pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
const privateKey = pair.privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64');
function signPackage(verificationKey: string, signingKey: string) {
  execFileSync(process.execPath, [resolve('scripts/windows-update.mjs'), 'sign', home], {
    cwd: home, stdio: 'ignore', env: { ...process.env, HULLDOWN_UPDATE_PUBLIC_KEY: verificationKey,
      WINDOWS_UPDATE_PRIVATE_KEY: signingKey },
  });
}
const version = '2.0.1';
const base = 'https://github.com/xTurl/Hulldown-releases/releases/download/v2.0.1/';
const file = 'hulldown-2.0.1-full.nupkg';
const pkg = Buffer.from('synthetic package');
const entry = [createHash('sha1').update(pkg).digest('hex').toUpperCase(), file, pkg.length].join(' ');
const request = vi.fn();
let metadata: string;
let service: typeof import('../main/services/windows-update');
let events: UpdateProgress[];
const control = (action: 'download' | 'cancel' | 'install') => service.controlUpdate(action, p => events.push(p));
const phase = () => service.currentUpdate()?.progress?.phase;
const ready = () => vi.waitFor(() => expect(phase()).toBe('ready'));
const failed = () => vi.waitFor(() => expect(phase()).toBe('error'));

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  request.mockReset();
  events = [];
  home = mkdtempSync(join(tmpdir(), 'hd-update-'));
  writeFileSync(join(home, 'package.json'), JSON.stringify({ version }));
  writeFileSync(join(home, 'RELEASES'), '\uFEFF' + entry);
  writeFileSync(join(home, file), pkg);
  signPackage(publicKey, privateKey);
  metadata = readFileSync(join(home, 'Hulldown-update.json'), 'utf8');
  vi.stubGlobal('__UPDATE_PUBLIC_KEY__', publicKey);
  vi.stubGlobal('fetch', request);
  service = await import('../main/services/windows-update');
  service.offerWindowsUpdate({ version, releaseUrl: base, downloadUrl: null }, base);
});
afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(home, { recursive: true, force: true });
});

it('blocks signing when either key is missing or the tested build uses a different key', () => {
  rmSync(join(home, 'Hulldown-update.json'));
  const other = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  expect(() => signPackage(publicKey, '')).toThrow();
  expect(() => signPackage('', privateKey)).toThrow();
  expect(() => signPackage(other, privateKey)).toThrow();
  expect(readdirSync(home)).not.toContain('Hulldown-update.json');
});

it('limits IPC to a single command and rejects a different release or signing key', () => {
  expect(updateArgs.safeParse(['install', base]).success).toBe(false);
  expect(updateArgs.safeParse(['run']).success).toBe(false);
  expect(service.signedManifest(metadata, version, publicKey)).toMatchObject({ version, size: pkg.length });
  expect(() => service.signedManifest(metadata, '3.0.0', publicKey)).toThrow();
  const other = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  expect(() => service.signedManifest(metadata, version, other)).toThrow();
  expect(() => service.signedManifest(metadata.replace(version, '3.0.0'), '3.0.0', publicKey)).toThrow();
  expect(service.windowsFeed('v' + version, [], version)).toBeUndefined();
});

it('offers the local feed only to an installed x64 Squirrel build with both canonical assets', () => {
  const assets = ['Hulldown-update.json', file].map(name => ({ name, browser_download_url: base + name }));
  const feed = () => service.windowsFeed('v' + version, assets, version);
  const win = (folder: string) => vi.stubGlobal('process', Object.create(process, {
    platform: { value: 'win32' }, arch: { value: 'x64' }, execPath: { value: folder + '\\hulldown.exe' },
  }));
  win('C:\\Test\\portable');
  expect(feed()).toBeUndefined();
  win('C:\\Other\\app-1.0.0');
  expect(feed()).toBeUndefined();
  win('C:\\Test\\app-1.0.0');
  expect(feed()).toBe(base);
  assets[0].browser_download_url = 'https://example.org/' + assets[0].name;
  expect(feed()).toBeUndefined();
});

it('streams progress, prevents duplicate downloads and waits for explicit installation and Squirrel success', async () => {
  request.mockResolvedValueOnce(Response.redirect('https://release-assets.githubusercontent.com/download'))
    .mockResolvedValueOnce(new Response(metadata))
    .mockResolvedValueOnce(new Response(new ReadableStream({
      start(c) { c.enqueue(pkg.subarray(0, 5)); c.enqueue(pkg.subarray(5)); c.close(); },
    })));
  expect(control('install')).toBe(false);
  expect(control('download')).toBe(true);
  expect(control('download')).toBe(false);
  await ready();
  expect(events).toContainEqual({ phase: 'downloading', received: 5, total: pkg.length });
  expect(events).toContainEqual({ phase: 'downloading', received: pkg.length, total: pkg.length });
  expect(squirrel.checkForUpdates).not.toHaveBeenCalled();
  expect(control('install')).toBe(true);
  expect(control('install')).toBe(false);
  await vi.waitFor(() => expect(squirrel.checkForUpdates).toHaveBeenCalledOnce());
  const dir = squirrel.setFeedURL.mock.calls[0][0].url;
  expect(readFileSync(join(dir, 'RELEASES'), 'utf8')).toBe(entry);
  expect(readFileSync(join(dir, file))).toEqual(pkg);
  expect(squirrel.quitAndInstall).not.toHaveBeenCalled();
  squirrel.emit('update-downloaded');
  await vi.waitFor(() => expect(squirrel.quitAndInstall).toHaveBeenCalledOnce());
  expect(squirrel.listenerCount('error')).toBe(0);
});

it.each(['oversize', 'truncated', 'corrupt', 'bad signature', 'unexpected redirect', 'interrupted'])('rejects %s and permits retry', async cause => {
  const response = cause === 'unexpected redirect' ? Response.redirect('https://example.org/file')
    : new Response(cause === 'bad signature' ? JSON.stringify({ ...JSON.parse(metadata), size: pkg.length - 1 }) : metadata);
  request.mockResolvedValueOnce(response);
  if (cause === 'interrupted') request.mockRejectedValueOnce(Error('network'));
  else if (!['unexpected redirect', 'bad signature'].includes(cause))
    request.mockResolvedValueOnce(new Response(cause === 'oversize' ? Buffer.alloc(pkg.length + 1) :
      cause === 'truncated' ? pkg.subarray(0, 2) : Buffer.alloc(pkg.length)));
  control('download');
  await failed();
  expect(control('install')).toBe(false);
  expect(squirrel.setFeedURL).not.toHaveBeenCalled();
  request.mockResolvedValueOnce(new Response(metadata)).mockResolvedValueOnce(new Response(pkg));
  expect(control('download')).toBe(true);
  await ready();
});

it('cancels a slow download and never hands a replaced package to Squirrel', async () => {
  request.mockImplementationOnce((_, { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
  }));
  control('download');
  expect(control('cancel')).toBe(true);
  await vi.waitFor(() => expect(phase()).toBe('available'));
  request.mockResolvedValueOnce(new Response(metadata)).mockResolvedValueOnce(new Response(pkg));
  control('download');
  await ready();
  const root = join(home, 'windows-updates');
  writeFileSync(join(root, readdirSync(root)[0], file), Buffer.alloc(pkg.length));
  control('install');
  await failed();
  expect(squirrel.setFeedURL).not.toHaveBeenCalled();
});

it('stays open on a Squirrel failure', async () => {
  request.mockResolvedValueOnce(new Response(metadata)).mockResolvedValueOnce(new Response(pkg));
  control('download');
  await ready();
  control('install');
  await vi.waitFor(() => expect(squirrel.checkForUpdates).toHaveBeenCalledOnce());
  squirrel.emit('error', Error('installation failed'));
  await failed();
  expect(squirrel.quitAndInstall).not.toHaveBeenCalled();
});
