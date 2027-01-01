// Only direct, public destinations used by the desktop UI. WG sign-in has its
// own stricter validation and never goes through the renderer's shell handler.
export const releasesUrl = 'https://github.com/xTurl/Hulldown-releases/releases';
const pages = new Set([
  releasesUrl,
  'https://github.com/xTurl/Hulldown',
  'https://github.com/xTurl/Hulldown/blob/main/CHANGELOG.md',
  'https://hulldown.app/privacy/',
  'https://discord.gg/jFCBdcpzgD',
  'https://developers.wargaming.net/reference/all/wot/account/info/',
  'https://wargaming.net/support/en/products/wot/',
  'https://modxvm.com/en/wn8-expected-values/',
  'https://tomato.gg/wnx',
  'https://www.youtube.com/@iyouxin',
  ...['Shell_types', 'Overmatch', 'Spotting'].map(section =>
    'https://wiki.wargaming.net/en/Battle_Mechanics#' + section),
]);

export function isNewsLink(link: string): boolean {
  return /^https:\/\/worldoftanks\.(eu|com|asia)\/en\/news\/(?:[\w-]+\/)*[\w-]*$/.test(link);
}

export function isExternalLink(link: string): boolean {
  if (pages.has(link) || isNewsLink(link) || /^https:\/\/worldoftanks\.(eu|com|asia)\/$/.test(link)) return true;
  if (!link.startsWith(releasesUrl + '/')) return false;
  const path = link.slice(releasesUrl.length);
  return /^\/tag\/v?\d+\.\d+\.\d+$/.test(path) ||
    /^\/download\/v?(\d+\.\d+\.\d+)\/(?:Hulldown-Setup\.exe|hulldown-linux-x64-\1\.(?:zip|AppImage))$/.test(path);
}
