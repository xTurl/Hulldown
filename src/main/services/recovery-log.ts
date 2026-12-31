import { battleLabel, diag } from './diagnostics';

/** Only the local alias and wall-clock time cross the journal boundary. */
export function battleTrace(battle: { playedAt: number; tankKey: string }) {
  const at = new Date(battle.playedAt);
  return {
    battle: battleLabel(`${battle.playedAt}:${battle.tankKey}`),
    day: [at.getFullYear(), at.getMonth()+1, at.getDate()].map(n => String(n).padStart(2, '0')).join('-'),
    time: [at.getHours(), at.getMinutes()].map(n => String(n).padStart(2, '0')).join(':'),
  };
}

export function fileIssue(error: unknown) {
  switch ((error as NodeJS.ErrnoException | undefined)?.code) {
    case 'ENOENT': case 'ENOTDIR': return 'missing';
    case 'EACCES': case 'EPERM': return 'denied';
    case 'EBUSY': case 'ETXTBSY': case 'EAGAIN': return 'busy';
    case 'SHORT_READ': case 'Z_BUF_ERROR': return 'incomplete';
    default: return 'unreadable';
  }
}

export type ReadIssue = ReturnType<typeof fileIssue> | 'format' | 'owner' | 'region' | 'duplicate' | 'unsupported-mode';

/** Aggregate even detailed scans. Thousands of old files shouldn't evict the last incident. */
export function readIssues(source: 'dossier' | 'garage' | 'replay') {
  const counts = new Map<ReadIssue, number>();
  return {
    add(issue: ReadIssue) { counts.set(issue, (counts.get(issue) ?? 0) + 1); },
    report() {
      for (const [issue, count] of counts) {
        const outcome = issue === 'owner' || issue === 'region' || issue === 'duplicate' || issue === 'unsupported-mode' ? 'skip'
          : issue === 'missing' ? 'empty' : 'warn';
        diag(source === 'replay' ? 'scan' : 'recovery', `${source}-${issue}`, outcome, { count });
      }
    },
  };
}
