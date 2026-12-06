'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';

// The compare tray (YP-27): up to four listings, kept in this browser only. The fifth is refused with a plain note.
const KEY = 'ajar.compare';
export const COMPARE_MAX = 4;
function read(): string[] { try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, COMPARE_MAX) : []; } catch { return []; } }
function write(v: string[]) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* no storage: the tray lasts for this page only */ } window.dispatchEvent(new Event('ajar-compare')); }
function useTray(): [string[], (v: string[]) => void] {
  const [v, setV] = useState<string[]>([]);
  useEffect(() => { const f = () => setV(read()); f(); window.addEventListener('ajar-compare', f); window.addEventListener('storage', f); return () => { window.removeEventListener('ajar-compare', f); window.removeEventListener('storage', f); }; }, []);
  return [v, (n) => { setV(n); write(n); }];
}
export function CompareButton({ slug }: { slug: string }) {
  const [tray, set] = useTray();
  const [msg, setMsg] = useState<string | null>(null);
  const on = tray.includes(slug);
  return (
    <span className="stack" data-testid="compare">
      <button type="button" className="btn btn--ghost btn--sm ghost sm" aria-pressed={on} onClick={() => {
        if (on) { set(tray.filter((s) => s !== slug)); setMsg(null); return; }
        if (tray.length >= COMPARE_MAX) { setMsg(`You can compare up to ${COMPARE_MAX}. Take one out first.`); return; }
        set([...tray, slug]); setMsg(null);
      }}>{on ? 'In compare' : 'Compare'}</button>
      {msg ? <span className="note bad small" role="alert">{msg}</span> : null}
      {tray.length ? <Link className="small" href={`/compare?ids=${tray.join(',')}`}>Compare {tray.length} {tray.length === 1 ? 'listing' : 'listings'}</Link> : null}
    </span>
  );
}
export function CompareRemove({ slug, rest }: { slug: string; rest: string[] }) {
  const [tray, set] = useTray();
  return <Link className="small" href={rest.length ? `/compare?ids=${rest.join(',')}` : '/compare'} onClick={() => set(tray.filter((s) => s !== slug))}>Take out</Link>;
}
/** On /compare with no list in the address: open the list kept in this browser. */
export function CompareOpen() {
  const [tray] = useTray();
  return tray.length ? <p><Link className="btn btn--primary" href={`/compare?ids=${tray.join(',')}`}>Compare my {tray.length} {tray.length === 1 ? 'listing' : 'listings'}</Link></p> : null;
}
