import { diag } from './diagnostics';
import https from 'https';
import { app } from 'electron';

import type { UpdateInfo } from '../../shared/types';

export function matchesBuild(name: string, platform = process.platform, arch = process.arch, version?: string) {
  if (platform === 'win32') return arch === 'x64' && name.toLowerCase() === 'hulldown-setup.exe';
  if (platform === 'linux' && version) return name === `hulldown-linux-${arch}-${version}.zip`;
  if (platform === 'linux' || platform === 'darwin')
    return name.toLowerCase().includes(`-${platform}-${arch}-`) && name.endsWith('.zip');
  return false;
}

const GITHUB_REPO = 'xTurl/Hulldown-releases';

/**
 * Fetches the latest GitHub release and returns update info if a newer version is available.
 * Returns null when up to date, on network error, or when running in dev mode.
 */
export function checkForUpdates(): Promise<UpdateInfo | null> {
  // Skip update checks in dev (unless HULLDOWN_FAKE_UPDATE is set for local testing)
  if (!app.isPackaged && !process.env.HULLDOWN_FAKE_UPDATE) {
    diag('network','update-dev','skip');
    return Promise.resolve(null);
  }

  if (process.env.HULLDOWN_FAKE_UPDATE) {
    return Promise.resolve({
      version: '999.0.0',
      releaseUrl: 'https://github.com/xTurl/Hulldown-releases/releases',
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
        res.on('data', (chunk: Buffer) => { body += chunk.toString(); });
        res.on('end', () => {
          try {
            const release = JSON.parse(body) as {
              tag_name: string;
              html_url: string;
              assets?: { name: string; browser_download_url: string }[];
            };
            const latest = (release.tag_name ?? '').replace(/^v/, '');
            const current = app.getVersion();
            if (!/^\d+\.\d+\.\d+/.test(latest) || !release.html_url) { finish('invalid'); return; }
            if (isNewer(latest, current)) {
              const asset = release.assets?.find(a => matchesBuild(a.name, process.platform, process.arch, latest));
              finish('available',res.statusCode,{
                version: latest,
                releaseUrl: release.html_url,
                downloadUrl: asset?.browser_download_url ?? null,
              });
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
