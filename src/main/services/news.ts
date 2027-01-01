import { diag } from './diagnostics';
import { isNewsLink } from './external-links';
import type { NewsItem, PatchItem } from '../../shared/types';

const NEWS_URLS: Record<string, string> = {
  EU:   'https://worldoftanks.eu/en/rss/news/',
  NA:   'https://worldoftanks.com/en/rss/news/',
  ASIA: 'https://worldoftanks.asia/en/rss/news/',
};

// Label explicit announcements. A guide that mentions rewards in passing
// is not a promotion, and "Updated" is not a release announcement.
const EVENT = /\b(events?|bonus|weekend|operation|discounts?|sale|challenges?|missions?|holiday|anniversary|season|promotion|ranked|x[235]|battle pass|marathon)\b/i;

function patchType(title: string): PatchItem['patchType'] | null {
  if (/\bhotfix\b/i.test(title)) return 'hotfix';
  if (/\bmicro[ -]?patch\b/i.test(title)) return 'micropatch';
  return /\b(?:update|patch notes)\b/i.test(title) ? 'update' : null;
}

export async function fetchNews(region: string): Promise<NewsItem[]> {
  const url = NEWS_URLS[region] || NEWS_URLS.EU;
  const response = await fetch(url, {
    redirect: 'error',
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(8000),
  });
  diag('network','news-http',response.ok?'ok':'error',{status:response.status});
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return parseRss(await response.text(), new URL(url).origin);
}

function extractTag(xml: string, tag: string): string {
  const cdata = new RegExp(`<${tag}[^>]*><!\\[CDATA\\[([\\s\\S]*?)\\]\\]><\\/${tag}>`, 'i').exec(xml);
  const found = cdata ?? new RegExp(`<${tag}[^>]*>([^<]*)<\\/${tag}>`, 'i').exec(xml);
  const value = found?.[1].trim() ?? '';
  return /^(null|undefined)$/i.test(value) ? '' : value;
}

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseRss(xml: string, origin: string): NewsItem[] {
  if (!/<rss\b[^>]*>[\s\S]*<\/rss\s*>/i.test(xml)) {
    diag('network', 'news-invalid', 'error');
    throw new Error('Invalid news feed');
  }
  const items: NewsItem[] = [];
  const itemRegex = /<item\b[^>]*?(?:\/>|>([\s\S]*?)<\/item>)/gi;
  let total = 0;
  let match;
  while ((match = itemRegex.exec(xml)) !== null) {
    total++;
    const content = match[1];
    if (!content) continue;
    const title = stripHtml(extractTag(content, 'title'));
    const link = [extractTag(content, 'link'), extractTag(content, 'guid')]
      .find(url => isNewsLink(url) && url.startsWith(origin + '/'));
    if (!title || !link) continue;
    const date = extractTag(content, 'pubDate');
    const timestamp = Date.parse(date);
    const pubDate = Number.isFinite(timestamp) ? date : '';
    const pubTimestamp = pubDate ? timestamp : 0;
    const description = stripHtml(extractTag(content, 'description')).slice(0, 220);
    const type = patchType(title);
    const version = type ? title.match(/\b\d+\.\d+(?:\.\d+)*\b/)?.[0] ?? null : null;
    items.push({ title, link, pubDate, pubTimestamp, description,
      isEvent: !type && EVENT.test(title), patchType: type, version });
  }
  if (total && !items.length) {
    diag('network', 'news-invalid', 'error', { invalid: total, total });
    throw new Error('Invalid news feed');
  }
  if (items.length < total) diag('network', 'news-partial', 'warn', { invalid: total - items.length, total });
  return items;
}
