/** Formats an RSS pubDate string as e.g. "Jul 8, 2026"; returns the raw string when unparseable. */
export function formatPubDate(pubDate: string): string {
  if (!pubDate) return '';
  const d = new Date(pubDate);
  return isNaN(d.getTime())
    ? pubDate
    : d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

export const number = (n: number) => n.toLocaleString('en-US');
export const signed = (n: number) => n.toLocaleString('en-US', { signDisplay: 'exceptZero' });
export const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
export const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
export const duration = (s: number) => (s > 0 ? Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') : '—');
export const assistedRating =
  'Hulldown adds half of assisted damage to direct damage in the WN8 formula. This differs from Tomato.gg WNX.';
