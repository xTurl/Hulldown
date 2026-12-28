import { tr } from '../i18n';
import type { ReplayScanResult } from '../../shared/types';

export function scanSummary(result: ReplayScanResult) {
  const { added, backfilled, pending, errors, unverified, errorFiles } = result;
  const parts = [tr('{0} added', added) + (pending == null ? '' : ' (' + tr('{0} pending', pending) + ')'), tr('{0} updated', backfilled)];
  if (unverified) parts.push(tr('{0} skipped (unknown owner)', unverified));
  if (errors) {
    parts.push(tr(errors === 1 ? '{0} unreadable file' : '{0} unreadable files', errors));
    if (errorFiles?.length) parts.push(errorFiles.join(', '));
  }
  return parts.join(' · ');
}
