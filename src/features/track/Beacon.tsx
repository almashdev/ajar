'use client';
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

// The first-party beacon: one small POST per page view to this site's own /api/track. No third party, no cookie:
// the server keys the visitor by a salted daily hash of the address.
export function send(kind: string, detail: Record<string, string> = {}) {
  try {
    const u = new URL(location.href);
    const utm = Object.fromEntries([...u.searchParams].filter(([k]) => k.startsWith('utm_')).map(([k, v]) => [k, v.slice(0, 80)]));
    const body = JSON.stringify({ kind, path: u.pathname, referrer: document.referrer && !document.referrer.startsWith(location.origin) ? document.referrer.slice(0, 300) : null, utm, detail });
    if (!navigator.sendBeacon?.('/api/track', new Blob([body], { type: 'application/json' }))) void fetch('/api/track', { method: 'POST', body, headers: { 'content-type': 'application/json' }, keepalive: true });
  } catch { /* never in the way */ }
}
export function Beacon() {
  const path = usePathname();
  useEffect(() => { send('page_view'); }, [path]);
  useEffect(() => {
    const on = (e: MouseEvent) => { const a = (e.target as HTMLElement | null)?.closest?.('a[href^="tel:"],a[href^="sms:"],a[href^="mailto:"]'); if (a) send('contact_click', { how: (a.getAttribute('href') ?? '').split(':')[0] ?? '' }); };
    document.addEventListener('click', on);
    return () => document.removeEventListener('click', on);
  }, []);
  return null;
}
