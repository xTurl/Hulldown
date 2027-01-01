import { currentUpdate, offerWindowsUpdate, windowsFeed } from './windows-update';
import { diag } from './diagnostics';
import https from 'https';
import { app } from 'electron';
import { z } from 'zod';
import { parseRows } from './external-rows';
import { isExternalLink, releasesUrl } from './external-links';

import type { UpdateInfo } from '../../shared/types';

export function matchesBuild(name: string, platform = process.platform, arch = process.arch, version?: string) {
  if (platform === 'win32') return arch === 'x64' && name.toLowerCase() === 'hulldown-setup.exe';
  if (platform === 'linux') {
    const extension = process.env.APPIMAGE ? 'AppImage' : 'zip';
    const prefix = `hulldown-linux-${arch}-`;
    return version ? name === `${prefix}${version}.${extension}` : name.startsWith(prefix) && name.endsWith(`.${extension}`);
  }
  if (platform === 'darwin')
    return name.toLowerCase().includes(`-${platform}-${arch}-`) && name.endsWith('.zip');
  return false;
}

const GITHUB_REPO = 'xTurl/Hulldown-releases';
const releaseInfo = z.object({
  tag_name: z.string().regex(/^v?\d+\.\d+\.\d+$/),
  draft: z.literal(false).optional(),
  prerelease: z.literal(false).optional(),
  html_url: z.httpUrl(),
  assets: z.unknown().optional(),
});
const download = z.object({
  name: z.string().trim().min(1),
  browser_download_url: z.httpUrl(),
});

/**
 * Fetches the latest GitHub release and returns update info if a newer version is available.
 * Returns null when up to date, on network error, or when running in dev mode.
 */
export function checkForUpdates(): Promise<UpdateInfo | null> {
  const pending = currentUpdate();
  if (pending) return Promise.resolve(pending);
  // Skip update checks in dev (unless HULLDOWN_FAKE_UPDATE is set for local testing)
  if (!app.isPackaged && !process.env.HULLDOWN_FAKE_UPDATE) {
    diag('network','update-dev','skip');
    return Promise.resolve(null);
  }

  if (process.env.HULLDOWN_FAKE_UPDATE) {
    return Promise.resolve({
      version: '999.0.0',
      releaseUrl: releasesUrl,
      downloadUrl: null,
    });
  }

  return new Promise((resolve) => {
    let done = false;
    const start = Date.now();
    function finish(code:string, status?:number, value: UpdateInfo|null = null) {
      if (done) return;
      done = true;
      diag('network','update-'+code, code==='timeout'?'timeout':value?'ok':code==='current'?'empty':'error',
        {status,durationMs:Date.now()-start});
      resolve(value);
    }
    const req = https.get(
      {
        hostname: 'api.github.com',
        path: `/repos/${GITHUB_REPO}/releases/latest`,
        headers: { 'User-Agent': `hulldown/${app.getVersion()}` },
      },
      (res) => {
        if (res.statusCode !== 200) { res.resume?.(); finish('http',res.statusCode); return; }
        res.on('error', () => finish('interrupted'));
        let body = '';
        res.on('data', (chunk: Buffer) => {
          if (done) return;
          if (body.length + chunk.length > 1024 * 1024) { finish('invalid'); res.destroy(); return; }
          body += chunk.toString();
        });
        res.on('end', () => {
          if (done) return;
          try {
            const release = releaseInfo.parse(JSON.parse(body));
            const latest = release.tag_name.replace(/^v/, '');
            const current = app.getVersion();
            if (isNewer(latest, current)) {
              const releaseUrl = releasesUrl + '/tag/' + release.tag_name;
              if (release.html_url.toLowerCase() !== releaseUrl.toLowerCase()) {
                finish('invalid', res.statusCode);
                return;
              }
              const assets = parseRows(release.assets, download);
              if (!assets && release.assets !== undefined) diag('network', 'update-assets-invalid', 'warn');
              if (assets && (assets.missing || assets.invalid)) {
                const { missing, invalid, total } = assets;
                diag('network', 'update-assets-partial', 'warn', { missing, invalid, total });
              }
              const prefix = releasesUrl + '/download/' + release.tag_name + '/';
              const asset = assets?.rows.find(a => matchesBuild(a.name, process.platform, process.arch, latest) &&
                isExternalLink(prefix + a.name) &&
                a.browser_download_url.toLowerCase() === (prefix + a.name).toLowerCase());
              const info = { version: latest, releaseUrl, downloadUrl: asset ? prefix + asset.name : null };
              const feed = windowsFeed(release.tag_name, assets?.rows ?? [], latest);
              if (!done) finish('available', res.statusCode, feed ? offerWindowsUpdate(info, feed) : info);
            } else {
              finish('current',res.statusCode);
            }
          } catch {
            finish('invalid',res.statusCode);
          }
        });
      },
    );
    req.on('error', () => finish('offline'));
    req.setTimeout(8000, () => { finish('timeout'); req.destroy(); });
  });
}

function isNewer(latest: string, current: string): boolean {
  const parse = (v: string) => v.split('.').map(n => parseInt(n, 10) || 0);
  const [lMaj, lMin, lPat] = parse(latest);
  const [cMaj, cMin, cPat] = parse(current);
  return lMaj > cMaj
    || (lMaj === cMaj && lMin > cMin)
    || (lMaj === cMaj && lMin === cMin && lPat > cPat);
}
