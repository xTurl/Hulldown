export function wgMode(key: string | undefined) {
  const value = key?.trim();
  return !value || value === 'your_wargaming_application_id_here'
    ? 'missing'
    : value === 'offline-qa'
      ? 'offline-qa'
      : 'configured';
}
export const wgConfiguration = wgMode(process.env.WG_API_KEY);
export const configuredKey = wgConfiguration === 'configured' ? process.env.WG_API_KEY!.trim() : '';
