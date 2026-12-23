import type { ReplayScanResult } from '../../shared/types';

export function scanSummary(result: ReplayScanResult) {
  const { added, backfilled, pending, errors, unverified, errorFiles } = result;
  const parts = [`${added} added${pending == null ? '' : ' (' + pending + ' pending)'}`, `${backfilled} updated`];
  if (unverified) parts.push(`${unverified} skipped (unknown owner)`);
  if (errors) {
    parts.push(`${errors} unreadable ${errors === 1 ? 'file' : 'files'}`);
    if (errorFiles?.length) parts.push(errorFiles.join(', '));
  }
  return parts.join(' · ');
}
