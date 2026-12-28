import { fetchNews } from './news';
import type { PatchItem } from '../../shared/types';

// Compatibility for callers using the original patches channel.
export async function fetchPatches(region: string): Promise<PatchItem[]> {
  const news = await fetchNews(region);
  return news.flatMap(item => item.patchType ? [{ ...item, patchType: item.patchType }] : []);
}
