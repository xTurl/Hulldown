import { routes, type UiCode, type UiFields, type Outcome } from '../shared/diagnostics';

export function uiEvent(code: UiCode, result: Outcome, fields: UiFields = {}) {
  // A missing bridge (or a closing window) must never interrupt the UI.
  return globalThis.window?.api?.diagnosticEvent?.(code, result, fields)?.catch(() => false);
}

export function screenRoute(path?: string) {
  return routes.find((route) => route === path) ?? '/:pathMatch(.*)*';
}

function activeModal(): UiFields['modal'] {
  const dialog = [...document.querySelectorAll('dialog[open],[aria-modal=true]')].at(-1) ?? document.querySelector('[data-battle-report]');
  if (!dialog) return 'none';
  if (dialog.querySelector('.coach-availability')) return 'coach-help';
  if (dialog.matches('[data-battle-report].timeline')) return 'map';
  if (dialog.querySelector('.coach-report')) return 'coach';
  // Pending battle details have no statistics table yet.
  if (dialog.matches('[data-battle-report]')) return 'stats';
  if (dialog.querySelector('.map-status,canvas')) return 'map';
  if (dialog.querySelector('.lab')) return 'lab';
  if (dialog.matches('[data-drill]') || dialog.querySelector('.lesson')) return 'training';
  return 'dialog';
}

export function markProblem(path?: string, syncError?: UiFields['syncError']) {
  const root = document.documentElement;
  return uiEvent('problem', 'warn', {
    route: screenRoute(path),
    modal: activeModal(),
    syncError,
    width: innerWidth,
    height: innerHeight,
    scale: Math.round(devicePixelRatio * 100),
    language: root.lang === 'pl' ? 'pl' : 'en',
    theme: root.dataset.theme === 'light' ? 'light' : 'dark',
  });
}
