'use client';
import { useEffect, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { poller } from '@almash/kit/live';
import { next, Typed } from './live';

// The pages of a renter or a lister update without a reload (0292): every 10 seconds the page asks for one short key, and reads itself again
// only when the key is new, in place, so nothing flashes and what is open stays open. Once a minute when nobody touches it, never on a
// hidden tab, and never while a form is being filled in: the update then comes when the form is sent or left.
const EVERY_MS = 10_000;
const FIELD = 'input:not([type=file]):not([type=hidden]), textarea, select, [contenteditable=true]';
export function AccountLive() {
  const router = useRouter(), path = usePathname();
  const typed = useRef(new Typed<Element>());
  useEffect(() => { typed.current.clear(); }, [path]);
  useEffect(() => {
    const forms = typed.current, due = poller(EVERY_MS);
    let key: string | null = null, waits = false, asking = false, over = false;
    const busy = () => !!document.activeElement?.matches(FIELD) || !!document.querySelector('dialog[open], [role="dialog"], details.act[open], [data-testid="error-panel"]') || forms.open((f) => f.isConnected);
    const show = () => { if (waits && !busy() && document.visibilityState === 'visible') { waits = false; router.refresh(); } };
    const ask = async () => {
      if (asking || over) return;
      asking = true;
      try {
        const r = await fetch('/api/live', { cache: 'no-store', signal: AbortSignal.timeout(8_000) });
        if (r.status === 401) { over = true; return; } // signed out: the page says so at the next tap
        if (r.ok) ({ key, waits } = next(key, String(((await r.json()) as { key: string }).key), waits));
      } catch { /* offline: the next look tries again */ } finally { asking = false; }
      show();
    };
    const on = (e: Event) => { const t = e.target as Element | null; if (t?.matches?.(FIELD)) forms.typed(t.closest('form') ?? t); };
    const off = (e: Event) => { forms.sent(e.target as Element); };
    const back = () => { if (document.visibilityState === 'visible') void ask(); };
    const t = setInterval(() => { show(); if (due()) void ask(); }, 1_000);
    void ask();
    document.addEventListener('input', on, true); document.addEventListener('submit', off, true); document.addEventListener('visibilitychange', back);
    return () => { over = true; clearInterval(t); document.removeEventListener('input', on, true); document.removeEventListener('submit', off, true); document.removeEventListener('visibilitychange', back); };
  }, [router]);
  return null;
}
