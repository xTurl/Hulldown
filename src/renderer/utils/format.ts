import { language, locale, tr } from '../i18n';

export function dateFormatter(options: Intl.DateTimeFormatOptions) {
  const formats = {
    en: new Intl.DateTimeFormat('en-GB', options),
    pl: new Intl.DateTimeFormat('pl-PL', options),
  };
  return {
    format: (time: number | Date) => formats[language.value].format(time),
    formatRange: (start: number | Date, end: number | Date) => formats[language.value].formatRange(start, end),
  };
}

/** Formats an RSS pubDate string as e.g. "Jul 8, 2026"; returns the raw string when unparseable. */
export function formatPubDate(pubDate: string): string {
  if (!pubDate) return '';
  const d = new Date(pubDate);
  return isNaN(d.getTime())
    ? pubDate
    : d.toLocaleDateString(locale.value, { year: 'numeric', month: 'short', day: 'numeric' });
}

export const fixed = (n: number, precision: number) =>
  language.value === 'pl' ? n.toFixed(precision).replace('.', ',') : n.toFixed(precision);
// Electron's numeric inputs can silently strip a decimal comma on an English OS.
export function parseLabAverage(text: string) {
  const value = text.trim();
  return /^(?:\d+(?:[.,]\d{0,2})?|[.,]\d{1,2})$/.test(value) ? Number(value.replace(',', '.')) : NaN;
}
export const number = (n: number) => n.toLocaleString(locale.value);
export function wn8Label(value?: number | null) {
  return value == null ? '—' : number(value);
}
export function ratingHint(metric: 'WN8' | 'WNX', estimated?: boolean, fallback?: boolean | number) {
  const notes = [];
  if (estimated) notes.push(tr(metric === 'WN8' ? 'This WN8 includes results estimated from counters.'
    : 'This WNX includes results estimated from counters.'));
  if (metric === 'WNX' && fallback) notes.push(tr('Tomato.gg uses fallback values for some tanks in this sample.'));
  return notes.join(' ') || undefined;
}
export const signed = (n: number) => n.toLocaleString(locale.value, { signDisplay: 'exceptZero' });
export const clock = dateFormatter({ hour: '2-digit', minute: '2-digit' });
export const date = dateFormatter({ day: 'numeric', month: 'short', year: 'numeric' });
export const duration = (s: number) => (s > 0 ? Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') : '—');
export function replayTime(time: number) {
  const ticks = Math.round(time * 10);
  return Math.floor(ticks / 600) + ':' + fixed((ticks % 600) / 10, 1).padStart(4, '0');
}
export const wnxDescription =
  'WNX compares damage, assistance, frags and spots with Tomato.gg values for each tank. Wins and defence do not count.';
