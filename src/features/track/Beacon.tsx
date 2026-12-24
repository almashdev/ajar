'use client';
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

// The first-party beacon: one small POST per page view to this site's own /api/track. No third party, no cookie:
// the server keys the visitor by a salted daily hash of the address.
let sid = '';   // one visit of this tab, for the Live map: kept in memory only
export function send(kind: string, detail: Record<string, string> = {}) {
  try {
    const u = new URL(location.href);
    const utm = Object.fromEntries([...u.searchParams].filter(([k]) => k.startsWith('utm_')).map(([k, v]) => [k, v.slice(0, 80)]));
    const body = JSON.stringify({ kind, sid: (sid ||= crypto.randomUUID()), path: u.pathname, referrer: document.referrer && !document.referrer.startsWith(location.origin) ? document.referrer.slice(0, 300) : null, utm, detail });
    if (!navigator.sendBeacon?.('/api/track', new Blob([body], { type: 'application/json' }))) void fetch('/api/track', { method: 'POST', body, headers: { 'content-type': 'application/json' }, keepalive: true });
  } catch { /* never in the way */ }
}
export function Beacon() {
  const path = usePathname();
  useEffect(() => {
    send('page_view');
    // what the page view means for interest: a listing looked at, a search made
    if (path.startsWith('/listing/')) send('browse');
    else if (path === '/search' || (path.startsWith('/rent') && new URLSearchParams(location.search).has('q'))) send('search');
  }, [path]);
  // still here: every 45 seconds while the page is on screen, and a goodbye when it closes
  useEffect(() => {
    const beat = () => { if (document.visibilityState === 'visible') send('beat'); }, bye = () => send('end'), back = (e: PageTransitionEvent) => { if (e.persisted) send('beat'); };
    const t = setInterval(beat, 45_000);
    document.addEventListener('visibilitychange', beat); addEventListener('pagehide', bye); addEventListener('pageshow', back);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', beat); removeEventListener('pagehide', bye); removeEventListener('pageshow', back); };
  }, []);
  useEffect(() => {
    const on = (e: MouseEvent) => { const a = (e.target as HTMLElement | null)?.closest?.('a[href^="tel:"],a[href^="sms:"],a[href^="mailto:"]'); if (a) send('contact_click', { how: (a.getAttribute('href') ?? '').split(':')[0] ?? '' }); };
    // a form with data-signal (the rent request form) counts once when it is first touched
    const started = new WeakSet<Element>();
    const focus = (e: FocusEvent) => { const f = (e.target as HTMLElement | null)?.closest?.('[data-signal]'); if (f && !started.has(f)) { started.add(f); send(f.getAttribute('data-signal') ?? 'form_started'); } };
    document.addEventListener('click', on); document.addEventListener('focusin', focus);
    return () => { document.removeEventListener('click', on); document.removeEventListener('focusin', focus); };
  }, []);
  return null;
}
