import { z } from 'zod';
import { areas, diagnosticModals, outcomes, routes, syncErrors, uiCodes, type Area } from '../../shared/diagnostics';

// Every channel has one owner. Diagnostic commands deliberately do not trace themselves.
export const policy = {
  'config:get': 'data',
  'config:save': 'data',
  'player:search': 'network',
  'wg:account': 'network',
  'player:info': 'network',
  'tanks:list': 'network',
  'tanks:details': 'network',
  'tanks:setup-icons': 'network',
  'tanks:field-icons': 'data',
  'tanks:thumbnails': 'data',
  'tanks:presentation': 'data',
  'tanks:saved-tips': 'data',
  'tanks:local-tips': 'data',
  'battle:local-debrief': 'data',
  'battle:icons': 'data',
  'battle:map': 'map',
  'battle:saved-debrief': 'data',
  'coach:local-report': 'data',
  'coach:historical-report': 'data',
  'coach:report-history': 'data',
  'cache:clearMem': 'data',
  'cache:clearPlayerInfo': 'data',
  'cache:clear': 'data',
  'cache:stats': 'data',
  'progress:list': 'data',
  'news:fetch': 'network',
  'patches:fetch': 'network',
  'replays:detect-folder': 'scan',
  'coach:wn8-lab': 'data',
  'coach:evidence': 'data',
  'training:preview': 'training',
  'training:current': 'training',
  'training:history': 'training',
  'session:review': 'data',
  'session:today': 'data',
  'replays:inspect-folder': 'scan',
  'player:detect': 'scan',
  'player:detect-all': 'scan',
  'replays:tank-maps': 'data',
  'replays:scan': 'scan',
  'replays:list': 'data',
  'replays:count': 'data',
  'replays:recent-stats': 'data',
  'replays:map-history': 'data',
  'replays:map-stats': 'data',
  'replays:tank-stats': 'data',
  'economy:history': 'data',
  'economy:goals': 'data',
  'replays:economy': 'data',
  'replays:sessions': 'data',
  'app:version': 'startup',
  'app:whats-new': 'startup',
  'app:mark-version-seen': 'startup',
  'update:check': 'network',
  'update:control': 'network',
  'dialog:openFolder': 'ui',
  'shell:openExternal': 'ui',
  'diagnostics:event': null,
  'diagnostics:control': null,
} as const satisfies Record<string, Area | null>;

const n = z.number().int().min(0).max(1e9);
const bool = z.boolean().optional();
export const eventSchema = z.tuple([
  z.enum(uiCodes),
  z.enum(outcomes),
  z.strictObject({
    op: n.optional(),
    count: n.optional(),
    total: n.optional(),
    match: bool,
    full: bool,
    auto: bool,
    version: n.optional(),
    durationMs: n.optional(),
    route: z.enum(routes).optional(),
    width: n.max(65536).optional(),
    height: n.max(65536).optional(),
    scale: n.max(3200).optional(),
    language: z.enum(['pl', 'en']).optional(),
    theme: z.enum(['dark', 'light']).optional(),
    modal: z.enum(diagnosticModals).optional(),
    syncError: z.enum(syncErrors).optional(),
  }),
]);
export const commandSchema = z.union([
  z.strictObject({ action: z.enum(['status', 'preview', 'export', 'clear', 'on', 'off', 'stop']) }),
  z.strictObject({ action: z.literal('verbose'), area: z.enum(areas), next: z.boolean() }),
]);

// Trusted service calls still pass through a field allowlist, including on disk reload.
const metrics = new Set(
  (
    'steam lastOnly invalid matched incomplete count total match full version durationMs auto width height scale battle pending added backfilled ' +
    'status attempt ageSec schema lastOp sourceOp scan op loaded cached force fallback rated wnxRated available current ' +
    'from to changed skipped errors unverified countersChanged duplicates missing complete before after ' +
    'owner region tank baseline delta retry found updated valid busy reason timeout saved corrected ' +
    'files eligible resolved candidates partial ambiguous estimated inspected unsupported grouped stale ' +
    'reports wins games garage dossier log replay temp shots hits incoming rows ready code mainLine mainColumn'
  ).split(' '),
);
const labels = new Set<string>([
  ...routes,
  ...diagnosticModals,
  'pl',
  'en',
  'dark',
  'light',
]);
// Computed property names can contain arbitrary values, including player data.
const knownProperties = new Set([
  'name', 'tag', 'tank_id', 'type', 'tier', 'statistics', 'all', 'battles', 'data', 'length', 'map', 'filter',
  'account_id', 'nickname', 'wins', 'damage_dealt', 'frags', 'survived_battles', 'spotted', 'xp', 'dropped_capture_points',
]);
export type Fields = Record<string, number | boolean | string | undefined>;
export function clean(fields: Fields) {
  const result: Fields = {};
  for (const [k, v] of Object.entries(fields).slice(0, 20)) {
    if (
      metrics.has(k) &&
      (typeof v === 'boolean' || (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= 1e9))
    )
      result[k] = v;
    if (typeof v !== 'string') continue;
    if (k === 'build' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v)) result[k] = v;
    if (k === 'app' && /^\d+\.\d+\.\d+$/.test(v) && v.length <= 24) result[k] = v;
    if (v.length > 24) continue;
    if (
      (['route', 'modal', 'language', 'theme'].includes(k) && labels.has(v)) ||
      (k === 'syncError' && syncErrors.some(channel => channel === v)) ||
      (k === 'read' && (v === 'null' || v === 'undefined')) ||
      (k === 'property' && knownProperties.has(v)) ||
      (k === 'day' && /^\d{4}-\d{2}-\d{2}$/.test(v)) ||
      (k === 'time' && /^\d\d:\d\d$/.test(v)) ||
      (k === 'game' && /^\d+(\.\d+){1,4}$/.test(v))
    )
      result[k] = v;
  }
  return result;
}

// Keep only known JS failure patterns and numeric positions in our own bundle.
// Never persist the exception message, filename, function name or stack.
export function failureFields(error: unknown): Fields {
  const fields: Fields = {};
  if (!(error instanceof Error)) return fields;
  if (error.name === 'TypeError') {
    const match = /^Cannot read properties of (null|undefined) \(reading '([^']*)'\)$/.exec(error.message);
    if (match) {
      fields.read = match[1];
      if (knownProperties.has(match[2])) fields.property = match[2];
    }
  }
  const frame = typeof error.stack === 'string' &&
    /^\s*at [^\r\n]*[\\/]\.vite[\\/]build[\\/]main\.js:(\d+):(\d+)\)?$/m.exec(error.stack);
  if (frame) {
    fields.mainLine = Number(frame[1]);
    fields.mainColumn = Number(frame[2]);
  }
  return fields;
}

export function reason(error: unknown) {
  const e = error as NodeJS.ErrnoException;
  const code = e?.code;
  if (
    code &&
    [
      'ENOSPC',
      'EACCES',
      'EPERM',
      'ENOENT',
      'EBUSY',
      'EROFS',
      'SQLITE_FULL',
      'SQLITE_BUSY',
      'SQLITE_LOCKED',
      'SQLITE_CANTOPEN',
      'SQLITE_CORRUPT',
      'SQLITE_READONLY',
      'MODULE_NOT_FOUND',
      'ERR_DLOPEN_FAILED',
    ].includes(code)
  )
    return code;
  if (e?.name === 'TimeoutError') return 'timeout';
  if (e?.name === 'AbortError') return 'aborted';
  if (e?.name === 'ZodError' || /^IPC param |^Invalid |^Expected /.test(e?.message ?? '')) return 'validation';
  if (e?.name === 'TypeError') return 'type-error';
  if (e?.name === 'ReferenceError') return 'reference-error';
  if (e?.name === 'RangeError') return 'range-error';
  if (e?.name === 'SyntaxError') return 'syntax-error';
  return 'unknown';
}
