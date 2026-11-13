/** A return path from a query string or form, made safe: relative paths only, no scheme, no host, no protocol-relative
 *  address, no backslash tricks, no control characters. Anything else gives the fallback. */
export function safeNext(raw: string | null | undefined, fallback = '/'): string {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 2000) return fallback;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(raw)) return fallback;
  if (!raw.startsWith('/') || raw.startsWith('//')) return fallback;
  let decoded = raw;
  try { decoded = decodeURIComponent(raw); } catch { return fallback; }
  // eslint-disable-next-line no-control-regex
  if (decoded.startsWith('//') || /[\u0000-\u001f\\]/.test(decoded) || /^\/[a-z][a-z0-9+.-]*:/i.test(decoded)) return fallback;
  try {
    const u = new URL(raw, 'https://placeholder.invalid');
    if (u.origin !== 'https://placeholder.invalid') return fallback;
    return u.pathname + u.search + u.hash;
  } catch { return fallback; }
}
