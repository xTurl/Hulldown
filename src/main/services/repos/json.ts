import { diag } from '../diagnostics';

type JsonSource = 'achievements' | 'local-details' | 'replay-evidence' | 'dossier' | 'drill-goal' |
  'drill-baseline' | 'drill-attempts' | 'tank-details' | 'player-info' | 'encyclopedia' |
  'tank-stats' | 'battle-debrief' | 'weekly-report' | 'xvm';

// Keep identifiers and JSON excerpts from parser exceptions out of the journal.
// Callers still validate the shape of successfully decoded values.
export function safeJsonParse<T>(json: string, source: JsonSource): T | null {
  try {
    return JSON.parse(json) as T;
  } catch {
    diag('data', source + '-json-invalid', 'warn');
    return null;
  }
}
