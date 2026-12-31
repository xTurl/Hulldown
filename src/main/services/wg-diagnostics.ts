import type { WgCommand, WgConnection } from '../../shared/types/wg-account';
import { diag } from './diagnostics';

// Neither the provider response nor any renderer-supplied value becomes an event code.
const actions = {
  connect: 'wg-link', connectSaved: 'wg-link-saved', restore: 'wg-restore',
  cancel: 'wg-link-cancel', disconnect: 'wg-disconnect', sync: 'wg-sync',
} as const;
const issues = {
  unavailable: 'wg-auth-unavailable', failed: 'wg-auth-request-failed', expired: 'wg-auth-expired',
  wrongPlayer: 'wg-auth-wrong-player', timeout: 'wg-auth-timeout', blocked: 'wg-auth-blocked',
  unauthorized: 'wg-auth-denied', storage: 'wg-auth-storage', removal: 'wg-removal-failed',
} as const;

export function recordWgResult(command: WgCommand, result: WgConnection) {
  if (result.issue) {
    diag('network', actions[command], result.issue === 'unavailable' ? 'skip' : 'error');
    diag('network', issues[result.issue], result.issue === 'timeout' ? 'timeout' :
      result.issue === 'unavailable' ? 'skip' : 'error');
  }
  if (command === 'disconnect') {
    if (result.revocation === 'confirmed') diag('network', 'wg-revocation-confirmed');
    else if (result.revocation === 'active') diag('network', 'wg-revocation-active', 'error');
    else diag('network', 'wg-revocation-unconfirmed', 'warn');
    return;
  }
  if (result.issue) return;
  if (command === 'cancel') return diag('network', actions[command], 'cancel');
  if (!result.linked || !result.snapshot) {
    return diag('network', actions[command], command === 'restore' ? 'empty' : 'cancel');
  }
  if (command === 'connectSaved' && result.temporary) diag('network', 'wg-link-memory-only', 'warn');
  else diag('network', actions[command]);
  if (!result.snapshot.garage || !result.snapshot.reserves) diag('network', 'wg-auth-partial', 'warn');
}
