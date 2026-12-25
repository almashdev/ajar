'use client';
import { useEffect, useRef, useState } from 'react';
import { FeedCard } from './FeedCard';
import { askParams } from './query';
import type { FeedAsk, FeedRead, FeedRow } from './types';

// The next pages, brought as the visitor reaches the end of the grid. Without JavaScript the link opens the next page. After
// a few pages it waits for a tap, so the end of the page can be reached. Going back from an item finds the same cards again.
const BY_ITSELF = 4;
interface Kept { rows: FeedRow[]; page: number; more: boolean }
const kept = new Map<string, Kept>();
let backAt = 0;
if (typeof window !== 'undefined') window.addEventListener('popstate', () => { backAt = Date.now(); });
const keyOf = (r: FeedRow) => `${r.src}:${r.id}`;

export function FeedMore({ ask, next, shown }: { ask: FeedAsk; /** the next page as an address */ next: string; /** the cards already on the page */ shown: string[] }) {
  const key = askParams(ask), first = ask.page ?? 1;
  const [s, set] = useState<Kept>(() => (Date.now() - backAt < 3000 && kept.get(key)) || { rows: [], page: first, more: true });
  const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle');
  const end = useRef<HTMLDivElement>(null), busy = useRef(false);
  const load = async () => {
    if (busy.current || !s.more) return;
    busy.current = true; setState('loading');
    try {
      const r = await fetch(`/api/feed?${askParams({ ...ask, page: s.page + 1 })}`);
      if (!r.ok) throw new Error(String(r.status));
      const f = (await r.json()) as FeedRead, seen = new Set([...shown, ...s.rows.map(keyOf)]);
      const n = { rows: [...s.rows, ...f.rows.filter((x) => !seen.has(keyOf(x)))], page: s.page + 1, more: f.more };
      kept.set(key, n); if (kept.size > 6) kept.delete(kept.keys().next().value!);
      set(n); setState('idle');
    } catch { setState('failed'); }
    busy.current = false;
  };
  const auto = s.more && state === 'idle' && (s.page - first + 1) % BY_ITSELF !== 0;
  useEffect(() => {
    if (!auto || !end.current) return;
    const o = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) void load(); }, { rootMargin: '900px' });
    o.observe(end.current);
    return () => o.disconnect();
  });
  return (
    <>
      {s.rows.map((r) => <FeedCard key={keyOf(r)} r={r} />)}
      <li className="feed-end"><div ref={end}>
        {s.more ? <a className="btn btn--ghost ghost" href={next} rel="next" aria-disabled={state === 'loading' || undefined} onClick={(e) => { e.preventDefault(); void load(); }}>{state === 'loading' ? 'Loading more' : state === 'failed' ? 'That did not load. Try again' : 'Show more'}</a> : <p className="muted small">That is everything here.</p>}
      </div></li>
    </>
  );
}
