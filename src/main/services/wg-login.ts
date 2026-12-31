import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { z } from 'zod';

const region = z.enum(['EU', 'NA', 'ASIA']);
export const sessionSchema = z.strictObject({
  owner: z.string().regex(/^(EU|NA|ASIA):[1-9]\d{0,15}$/),
  token: z.string().min(1).max(2048).regex(/^[!-~]+$/),
  expires: z.int().positive(),
});

export type WgSession = z.infer<typeof sessionSchema>;
export class LoginError extends Error {
  constructor(readonly reason: 'wrongPlayer' | 'expired' | 'timeout' | 'blocked' | 'unauthorized') { super(reason); }
}

export function loginLocation(location: unknown, realm: string, callback: string, applicationId: string) {
  const trusted = region.safeParse(realm);
  if (!trusted.success || typeof location !== 'string' || /[\s\\]/.test(location)) throw new LoginError('blocked');
  const url = new URL(location);
  if (url.origin !== 'https://' + trusted.data.toLowerCase() + '.wargaming.net' ||
      url.username || url.password || url.pathname !== '/id/openid/' || url.hash ||
      url.searchParams.has('access_token')) throw new LoginError('blocked');
  const targets = url.searchParams.getAll('openid.return_to');
  if (targets.length !== 1) throw new LoginError('blocked');
  const target = new URL(targets[0]);
  const suffix = { EU: 'eu', NA: 'com', ASIA: 'asia' }[trusted.data];
  const matches = (name: string, expected: string) => {
    const values = target.searchParams.getAll(name);
    return values.length === 1 && values[0] === expected;
  };
  if (target.origin !== 'https://api.worldoftanks.' + suffix || target.pathname !== '/id/complete/' ||
      target.username || target.password || target.hash || target.searchParams.has('access_token') ||
      !matches('redirect_uri', callback) || !matches('application_id', applicationId)) throw new LoginError('blocked');
  return url.href;
}

function readLogin(params: URLSearchParams, realm: string): WgSession {
  const single = (key: string) => {
    const values = params.getAll(key);
    if (values.length !== 1) throw new LoginError('blocked');
    return values[0];
  };
  if (single('status') !== 'ok') throw new LoginError('blocked');
  const expires = single('expires_at');
  if (!/^[1-9]\d{9}$/.test(expires)) throw new LoginError('blocked');
  const parsed = sessionSchema.safeParse({
    owner: realm + ':' + single('account_id'), token: single('access_token'), expires: Number(expires) * 1000,
  });
  if (!parsed.success) throw new LoginError('blocked');
  return parsed.data;
}

const headers = {
  Connection: 'close', 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};

// WG puts credentials in the return URL. Consume one grant, then redirect to
// a query-free page even when scripting is disabled. Never log the request.
export function waitForLogin(realm: string, signal: AbortSignal, language: string,
  launch: (callback: string) => Promise<void>): Promise<WgSession> {
  const path = '/wg/' + randomBytes(32).toString('hex');
  return new Promise((resolve, reject) => {
    const server = createServer({ headersTimeout: 8000, requestTimeout: 10000 });
    let done = false;
    const abort = () => fail(new LoginError('blocked'));
    const timer = setTimeout(() => fail(new LoginError('timeout')), 180000);
    function stop() {
      done = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    }
    function fail(error: unknown) {
      if (done) return;
      stop();
      server.close();
      server.closeAllConnections();
      reject(error);
    }
    server.on('error', () => fail(new LoginError('blocked')));
    server.on('clientError', (_error, socket) => socket.destroy());
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, { once: true });
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (done || !address || typeof address === 'string') { server.close(); return abort(); }
      const host = '127.0.0.1:' + address.port;
      server.on('request', (req, res) => {
        if (req.method !== 'GET' || req.headers.host !== host || req.headers['transfer-encoding'] ||
            (req.headers['content-length'] && req.headers['content-length'] !== '0')) {
          res.writeHead(404, headers).end();
          return;
        }
        if (done && req.url === '/complete') {
          res.writeHead(200, headers).end('<!doctype html><meta charset="utf-8"><title>Hulldown</title><h1>Hulldown</h1><p>' +
            (language === 'pl' ? 'Wróć do Hulldowna, aby sprawdzić połączenie. Możesz zamknąć tę kartę.'
              : 'Return to Hulldown to check your connection. You can close this tab.') + '</p>');
          server.close();
          return;
        }
        if (done || !req.url?.startsWith(path + '?')) {
          res.writeHead(404, headers).end();
          return;
        }
        stop();
        res.writeHead(303, { ...headers, Location: '/complete' }).end();
        // Keep only the static page alive briefly for the browser's second GET.
        server.unref();
        const cleanup = setTimeout(() => { server.close(); server.closeAllConnections(); }, 5000);
        cleanup.unref();
        server.once('close', () => clearTimeout(cleanup));
        try { resolve(readLogin(new URLSearchParams(req.url.slice(path.length + 1)), realm)); }
        catch { reject(new LoginError('blocked')); }
      });
      void Promise.resolve().then(() => launch('http://' + host + path)).catch(() => abort());
    });
  });
}
