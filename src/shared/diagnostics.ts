export const areas = ['all', 'startup', 'data', 'scan', 'recovery', 'network', 'ui', 'map', 'training'] as const;
export type Area = (typeof areas)[number];
export const outcomes = [
  'ok',
  'skip',
  'empty',
  'error',
  'warn',
  'start',
  'cancel',
  'retry',
  'detail',
  'timeout',
] as const;
export type Outcome = (typeof outcomes)[number];

export const routes = [
  '/',
  '/battle/:id',
  '/monitor',
  '/tanks',
  '/tanks/:id',
  '/compare',
  '/analytics',
  '/economy',
  '/coach',
  '/news',
  '/patches',
  '/tutorials',
  '/settings',
  '/:pathMatch(.*)*',
] as const;
export const uiCodes = [
  'guide-view',
  'news-view',
  'player-loaded',
  'vehicles-loaded',
  'vue-ready',
  'vue-error',
  'window-error',
  'rejection',
  'route',
  'route-error',
  'online',
  'offline',
  'setup',
  'scan-request',
  'scan-queued',
  'scan-skipped',
  'scan-stale',
  'scan-applied',
  'scan-unchanged',
  'day-change',
  'session-view',
  'report-open',
  'report-view',
  'map-view',
  'shots-view',
  'hits-view',
  'coach-view',
  'lab-view',
  'trend-view',
  'tank-view',
  'drill-view',
  'monitor-view',
  'problem',
  'preload-ready',
  'sync-request',
  'dialog',
] as const;
export type UiCode = (typeof uiCodes)[number];
export const diagnosticModals = ['none', 'dialog', 'coach-help', 'coach', 'stats', 'map', 'lab', 'training'] as const;
export const syncErrors = ['player:info', 'tanks:list'] as const;
export interface UiFields {
  count?: number;
  total?: number;
  match?: boolean;
  full?: boolean;
  version?: number;
  durationMs?: number;
  auto?: boolean;
  route?: (typeof routes)[number];
  width?: number;
  height?: number;
  scale?: number;
  language?: 'pl' | 'en';
  theme?: 'light' | 'dark';
  modal?: (typeof diagnosticModals)[number];
  syncError?: (typeof syncErrors)[number];
}
export type DiagnosticCommand =
  | { action: 'status' | 'preview' | 'export' | 'clear' | 'off' | 'on' | 'stop' }
  | { action: 'verbose'; area: Area; next: boolean };
export interface DiagnosticStatus {
  enabled: boolean;
  until: number;
  next: boolean;
  area: Area;
  written: number;
  failure: string;
  report?: string;
  export?: 'saved' | 'cancel' | 'error';
}
