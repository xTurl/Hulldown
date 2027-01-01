import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { checkForUpdates } from '../main/services/updater';

const diag = vi.hoisted(() => vi.fn());
vi.mock('../main/services/diagnostics', () => ({ diag }));
const get = vi.hoisted(() => vi.fn());
const app = vi.hoisted(() => ({ isPackaged: true, getVersion: () => '1.12.2' }));
vi.mock('https', () => ({ default: { get } }));
vi.mock('electron', () => ({ app }));

const repo = 'https://github.com/xTurl/Hulldown-releases/releases';
const releaseUrl = repo + '/tag/v1.12.10';
const asset = (name: string) => ({ name, browser_download_url: repo + '/download/v1.12.10/' + name });
const linux = asset('hulldown-linux-x64-1.12.10.zip');
const appImage = asset('hulldown-linux-x64-1.12.10.AppImage');
const windows = asset('Hulldown-Setup.exe');
const release = { tag_name: 'v1.12.10', html_url: releaseUrl,
  assets: [asset('SHA256SUMS'), asset('hulldown-linux-arm64-1.12.10.zip'),
    asset('Other-Setup.exe'), asset('hulldown-linux-x64-1.12.2.zip'), windows, appImage, linux] };

beforeEach(() => {
  vi.stubEnv('HULLDOWN_FAKE_UPDATE', undefined);
  vi.stubEnv('APPIMAGE', undefined);
  app.isPackaged = true;
  get.mockReset();
  diag.mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function respond(body: string, statusCode = 200) {
  get.mockImplementationOnce((_, receive) => {
    const response = Object.assign(new EventEmitter(), { statusCode });
    receive(response);
    response.emit('data', Buffer.from(body.slice(0, 7)));
    response.emit('data', Buffer.from(body.slice(7)));
    response.emit('end');
    return Object.assign(new EventEmitter(), { setTimeout: vi.fn() });
  });
}

it.each([
  ['linux', 'x64', linux.browser_download_url],
  ['win32', 'x64', windows.browser_download_url],
  ['win32', 'arm64', null],
  ['darwin', 'x64', null],
])('offers only a matching download for %s / %s and retains the release link', async (platform, arch, downloadUrl) => {
  vi.stubGlobal('process', Object.create(process, { platform: { value: platform }, arch: { value: arch } }));
  respond(JSON.stringify(release));
  await expect(checkForUpdates()).resolves.toEqual({ version: '1.12.10', releaseUrl, downloadUrl });
  expect(get).toHaveBeenCalledWith(expect.objectContaining({
    hostname: 'api.github.com', path: '/repos/xTurl/Hulldown-releases/releases/latest',
  }), expect.any(Function));
});

it('keeps AppImage users on the same format or links to the release if it is missing', async () => {
  vi.stubEnv('APPIMAGE', '/home/test/Applications/Hulldown.AppImage');
  vi.stubGlobal('process', Object.create(process, { platform: { value: 'linux' }, arch: { value: 'x64' } }));
  const other = [linux, asset('hulldown-linux-arm64-1.12.10.AppImage'), asset('hulldown-linux-x64-1.12.2.AppImage')];
  respond(JSON.stringify({ ...release, assets: [...other, appImage] }));
  await expect(checkForUpdates()).resolves.toMatchObject({ downloadUrl: appImage.browser_download_url });
  respond(JSON.stringify({ ...release, assets: other }));
  await expect(checkForUpdates()).resolves.toMatchObject({ downloadUrl: null, releaseUrl });
});

it.each(['v1.12.2', '1.12.1', 'v1.9.9', 'v0.99.99'])('does not propose the same or older release %s', async tag_name => {
  respond(JSON.stringify({ ...release, tag_name }));
  await expect(checkForUpdates()).resolves.toBeNull();
  expect(diag.mock.calls[0][1]).toBe('update-current');
});

it('ignores malformed JSON and unsuccessful HTTP responses', async () => {
  respond('{"tag_name":');
  respond(JSON.stringify(release), 503);
  await expect(checkForUpdates()).resolves.toBeNull();
  await expect(checkForUpdates()).resolves.toBeNull();
  expect(diag.mock.calls.map(([,code])=>code)).toEqual(['update-invalid','update-http']);
});

it('skips broken assets before a matching installer and falls back to the release page', async () => {
  vi.stubGlobal('process', Object.create(process, { platform: { value: 'win32' }, arch: { value: 'x64' } }));
  const broken = [null, { ...windows, name: null }, { ...windows, browser_download_url: null },
    { ...windows, browser_download_url: 'invalid' }];
  respond(JSON.stringify({ ...release, assets: [...broken, windows] }));
  expect(await checkForUpdates()).toEqual({ version: '1.12.10', releaseUrl, downloadUrl: windows.browser_download_url });
  expect(diag).toHaveBeenCalledWith('network', 'update-assets-partial', 'warn', { missing: 1, invalid: 3, total: 5 });
  for (const assets of [broken, null, {}]) {
    respond(JSON.stringify({ ...release, assets }));
    expect(await checkForUpdates()).toEqual({ version: '1.12.10', releaseUrl, downloadUrl: null });
  }
});

it('rejects unusable release metadata before showing the update banner', async () => {
  for (const body of [null, { ...release, tag_name: null }, { ...release, html_url: null },
    { ...release, html_url: {} }, { ...release, html_url: 'null' }]) {
    respond(JSON.stringify(body));
    expect(await checkForUpdates()).toBeNull();
    expect(diag.mock.calls.at(-1)?.[1]).toBe('update-invalid');
  }
});

it('finishes offline and destroys a stalled request on timeout', async () => {
  const destroy = vi.fn();
  const request = Object.assign(new EventEmitter(), { setTimeout: vi.fn(), destroy });
  get.mockReturnValueOnce(request);
  const stalled = checkForUpdates();
  request.setTimeout.mock.calls[0][1]();
  await expect(stalled).resolves.toBeNull();
  expect(destroy).toHaveBeenCalledOnce();
  const offline = Object.assign(new EventEmitter(), { setTimeout: vi.fn() });
  get.mockReturnValueOnce(offline);
  const result = checkForUpdates();
  offline.emit('error', new Error('offline'));
  await expect(result).resolves.toBeNull();
  expect(diag.mock.calls.map(([,code])=>code)).toEqual(['update-timeout','update-offline']);
});

it('does not contact GitHub during development', async () => {
  app.isPackaged = false;
  await expect(checkForUpdates()).resolves.toBeNull();
  expect(get).not.toHaveBeenCalled();
});

it('rejects releases from other sources and never uses an unexpected download path', async () => {
  vi.stubGlobal('process', Object.create(process, { platform: { value: 'win32' }, arch: { value: 'x64' } }));
  for (const fields of [{ html_url: 'https://demo.invalid/' }, { html_url: repo + '/tag/v1.0.0' },
    { draft: true }, { prerelease: true }, { tag_name: 'v1.13.0-preview' }]) {
    respond(JSON.stringify({ ...release, ...fields }));
    await expect(checkForUpdates()).resolves.toBeNull();
  }
  for (const url of ['https://demo.invalid/Hulldown-Setup.exe', repo + '/download/v1.0.0/Hulldown-Setup.exe',
    windows.browser_download_url + '?redirect=other', repo + '/download/v1.12.10/Other.exe']) {
    respond(JSON.stringify({ ...release, assets: [{ ...windows, browser_download_url: url }] }));
    await expect(checkForUpdates()).resolves.toEqual({ version: '1.12.10', releaseUrl, downloadUrl: null });
  }
});
