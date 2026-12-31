import { shell } from 'electron';
import { z } from 'zod';
import type { WgCommand, WgConnection, WgRevocation, WgSnapshot } from '../../shared/types/wg-account';
import { configuredKey } from './wg-mode';
import { diag } from './diagnostics';
import { LoginError, loginLocation, waitForLogin, type WgSession } from './wg-login';
import { forget, persist, restore, savedSession } from './wg-session';
import { readWallet, stillHasAccess, wgRequest, type Language, type Player } from './wg-wallet';

const day = 86400;
let pending: AbortController | undefined;
let current: WgSession | undefined;
let temporary = false;
let snapshot: WgSnapshot | undefined;
let expiryTimer: ReturnType<typeof setTimeout> | undefined;
type Issue = WgConnection['issue'];

async function revoke(session: WgSession, verifyFor?: Player): Promise<WgRevocation> {
  try {
    await wgRequest(session.owner.split(':')[0], 'auth/logout', { access_token: session.token });
    // Only an explicit disconnect checks the former grant. No retries or background probes.
    if (verifyFor && await stillHasAccess(verifyFor, session.token)) return 'active';
    return 'unconfirmed';
  } catch (e) {
    return e instanceof LoginError && e.reason === 'expired' ? 'confirmed' : 'unconfirmed';
  }
}

export function cancelWgRequest() {
  pending?.abort();
  pending = undefined;
}

function clear() {
  clearTimeout(expiryTimer);
  const prior = current;
  current = snapshot = undefined;
  temporary = false;
  return prior;
}

function discard(issue?: Issue): WgConnection {
  clear();
  if (!forget()) issue = 'removal';
  return { linked: false, issue };
}

export function checkWgExpiry() {
  if (!current) return;
  const remaining = current.expires - Date.now();
  clearTimeout(expiryTimer);
  if (remaining <= 0) {
    cancelWgRequest();
    return discard('expired');
  }
  expiryTimer = setTimeout(checkWgExpiry, remaining);
  expiryTimer.unref();
}

function status(issue?: Issue): WgConnection {
  const ended = checkWgExpiry();
  if (ended) return ended;
  if (!current) return { linked: false, issue };
  // Explicit projection. The credential itself must never cross IPC.
  return { linked: true, expiresAt: current.expires, temporary, snapshot, issue };
}

export function changeWgPlayer() {
  if (!forget()) throw new Error('Session removal failed');
  cancelWgRequest();
  const previous = clear();
  if (previous) void revoke(previous);
}

export async function closeWgSession() {
  cancelWgRequest();
  const sessionOnly = temporary;
  const previous = clear();
  if (previous && sessionOnly) await revoke(previous);
}

function checkLifetime(session: WgSession, maxSeconds: number) {
  const remaining = session.expires - Date.now();
  if (remaining <= 0) throw new LoginError('expired');
  if (remaining > (maxSeconds + 300) * 1000) throw new LoginError('blocked');
}

export async function wgAccount(player: Player, command: WgCommand, language: Language): Promise<WgConnection> {
  const owner = player.region + ':' + player.accountId;
  if (current && current.owner !== owner) changeWgPlayer();
  if (command === 'cancel') {
    cancelWgRequest();
    return status();
  }
  if (command === 'disconnect') {
    cancelWgRequest();
    const previous = current;
    const result = discard();
    result.revocation = previous ? await revoke(previous, player) : 'unconfirmed';
    return result;
  }
  if (!configuredKey || !['EU', 'NA', 'ASIA'].includes(player.region)) return status('unavailable');
  const ended = checkWgExpiry();
  if (ended || pending) return ended ?? status();
  const controller = new AbortController();
  pending = controller;
  const { signal } = controller;
  const remember = command === 'connectSaved';
  const signingIn = !current && (remember || command === 'connect');
  const maxSeconds = signingIn && !remember ? day : 7 * day;
  let candidate: WgSession | undefined;
  try {
    if (!current && command === 'restore') {
      try { candidate = await restore(signal); } catch { return { linked: false, issue: 'storage' }; }
      if (!candidate || signal.aborted) return { linked: false };
      if (candidate.owner !== owner) return discard();
      checkLifetime(candidate, maxSeconds);
      current = candidate;
      checkWgExpiry();
    }
    if (signingIn) {
      // Never silently supersede a locked or undeletable credential.
      try { if (savedSession()) return status('storage'); } catch { return status('storage'); }
      let stage = 'wg-auth-listener';
      try {
        candidate = await waitForLogin(player.region, signal, language, async callback => {
          stage = 'wg-auth-login-request';
          const data = await wgRequest(player.region, 'auth/login', {
            nofollow: '1', redirect_uri: callback, expires_at: String(maxSeconds),
          }, signal);
          stage = 'wg-auth-location';
          const url = loginLocation(z.object({ location: z.string() }).parse(data).location, player.region, callback, configuredKey);
          stage = 'wg-auth-browser';
          if (!signal.aborted) await shell.openExternal(url);
          stage = 'wg-auth-return';
        });
      } catch (error) {
        if (!signal.aborted) diag('network', stage, 'error');
        throw error;
      }
      if (candidate.owner !== owner) throw new LoginError('wrongPlayer');
    }
    const session = current ?? candidate;
    if (!session || signal.aborted) return { linked: false };
    checkLifetime(session, maxSeconds);
    const result = await readWallet(player, session.token, language, signal);
    if (signal.aborted) return { linked: false };
    checkLifetime(session, maxSeconds);
    if (signingIn) {
      let saved = false;
      if (remember) {
        try { saved = await persist(session, signal); } catch { /* Memory-only session. */ }
      }
      if (signal.aborted) return { linked: false };
      checkLifetime(session, maxSeconds);
      temporary = !saved;
      current = session;
    }
    snapshot = result;
    return status();
  } catch (error) {
    if (signal.aborted) return { linked: false };
    if (error instanceof LoginError) {
      if (error.reason === 'expired' || error.reason === 'unauthorized' || error.reason === 'wrongPlayer' || (!signingIn && error.reason === 'blocked'))
        return discard(error.reason);
      return status(error.reason);
    }
    return status('failed');
  } finally {
    controller.abort();
    if (pending === controller) pending = undefined;
    if (signingIn && candidate && candidate !== current) void revoke(candidate);
  }
}
