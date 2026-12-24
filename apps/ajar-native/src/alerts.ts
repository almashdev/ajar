// Where a tapped alert or a link goes. Pure, no React Native import, so node --test covers it.
/** A path of this site from a tapped alert or a link: "/account/requests/1", or null for anything that is not ours. */
export function appPath(raw: unknown): string | null {
  const s = typeof raw === 'string' ? raw.trim() : '';
  const path = s.replace(/^https:\/\/(www\.)?ajar\.rent(?=\/|$)/, '').replace(/^ajar:\/\/\/?/, '/') || (s ? '/' : '');
  return /^\/(?!\/)[^\\\s]{0,500}$/.test(path) && !/[\u0000-\u001f]/.test(path) ? path : null;
}
/** The page of an alert, wherever the phone put it: Firebase's data, Expo's content data, or the raw iPhone payload. */
export function alertPath(x: unknown): string | null {
  const at = (o: unknown, ...keys: string[]): unknown => keys.reduce<unknown>((v, k) => (v && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined), o);
  for (const v of [at(x, 'data', 'url'), at(x, 'notification', 'request', 'content', 'data', 'url'), at(x, 'notification', 'request', 'trigger', 'payload', 'url'), at(x, 'notification', 'request', 'trigger', 'remoteMessage', 'data', 'url')]) {
    const p = appPath(v);
    if (p) return p;
  }
  return null;
}
