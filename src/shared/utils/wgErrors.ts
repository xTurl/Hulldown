const WG_ERROR_MAP: Record<string, string> = {
  OFFLINE_QA: 'WG sync is disabled in this test build. Local battle reports are available.',
  SOURCE_NOT_AVAILABLE:     'WG statistics server is temporarily unavailable. Please try again in a moment.',
  INVALID_APPLICATION_ID:   'API key is invalid or missing. Please contact support.',
  REQUEST_LIMIT_EXCEEDED:   'Too many requests. Please wait a moment and try again.',
  APPLICATION_IS_BLOCKED:   'API application is blocked. Please contact support.',
  INVALID_IP_ADDRESS:       'IP address not allowed by WG API.',
  SEARCH_NOT_SPECIFIED:     'Search query is missing.',
  NOT_ENOUGH_SEARCH_LENGTH: 'Search query is too short.',
};

export function isWgErrorCode(value: unknown): value is string {
  return typeof value === 'string' && Object.hasOwn(WG_ERROR_MAP, value);
}

export function friendlyWgError(e: unknown, fallback: string): string {
  const msg = e instanceof Error ? e.message : String(e);
  const detail = msg.split('\n')[0].replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, '');
  if (/fetch failed|failed to fetch|ENOTFOUND|EAI_AGAIN|ERR_INTERNET_DISCONNECTED|timed out|TimeoutError/i.test(detail))
    return 'Wargaming is unreachable. Local reports are available. Check your connection and sync again.';
  if (/^(?:SyntaxError: )?Invalid (?:WG response|player statistics|player search results|vehicle statistics|vehicle encyclopedia)$/.test(detail))
    return 'Wargaming returned incomplete data. Please try again in a moment.';
  if (detail === 'Player profile unavailable. Check your account and region in Settings.') return detail;
  const code = detail.match(/\b[A-Z][A-Z_]{2,}\b/g)?.find(isWgErrorCode);
  return code ? WG_ERROR_MAP[code] : `${fallback}: ${detail}`;
}
