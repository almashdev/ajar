'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ListingCard } from '@/features/site/CardView';
import { homeForYou } from '@/server/actions/home';
import type { Card } from '@/server/site';

// The home page for each visitor (YP-41). The listings someone opened are remembered in this browser only (no
// account needed, nothing kept about them on our side, no outside tracker); with them the home page adds rails for
// picking up where they left off, more like those, their saved listings and new listings in their area. A visitor
// with nothing remembered sees the regular home page. One button forgets it all.
export const RECENT_KEY = 'ajar.recent';
export const PLACE_KEY = 'ajar.place';
const readList = (): string[] => { try { const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 20) : []; } catch { return []; } };
const readPlace = (): string => { try { return localStorage.getItem(PLACE_KEY) ?? ''; } catch { return ''; } };
interface Rail { id: string; title: string; rows: Card[]; more?: string }
const TITLE: Record<string, string> = { recent: 'Pick up where you left off', like: 'More like what you looked at', saved: 'Your saved listings' };

/** On a listing page: remember it as the newest viewed (and its area), keeping 20. */
export function RememberView({ id, place }: { id: string; place: string | null }) {
  useEffect(() => {
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...readList().filter((x) => x !== id)].slice(0, 20)));
      if (place && !localStorage.getItem(PLACE_KEY)) localStorage.setItem(PLACE_KEY, place);
    } catch { /* private mode: nothing is remembered */ }
  }, [id, place]);
  return null;
}

export function ForYou() {
  const [rails, setRails] = useState<Rail[]>([]);
  useEffect(() => {
    let live = true;
    const recent = readList(), place = readPlace();
    homeForYou(recent, place).then((r) => { if (live) setRails(r); }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  if (!rails.length) return null;
  const forget = () => { try { localStorage.removeItem(RECENT_KEY); localStorage.removeItem(PLACE_KEY); } catch { /* nothing to clear */ } setRails((r) => r.filter((x) => x.id === 'saved')); };
  return (
    <section className="foryou" aria-label="For you" data-testid="for-you">
      {rails.map((r) => <div key={r.id} data-rail={r.id}>
        <h2>{TITLE[r.id] ?? r.title}</h2>
        <ul className="cards">{r.rows.map((c) => <ListingCard key={c.id} c={c} />)}</ul>
        {r.more ? <p className="small"><Link href={r.more}>See more</Link></p> : null}
      </div>)}
      {rails.some((r) => r.id !== 'saved') ? <p className="small muted">Picked from what you opened on this device. Nothing leaves it except to choose these. <button type="button" className="btn btn--ghost btn--sm ghost sm" onClick={forget}>Forget what I looked at</button></p> : null}
    </section>
  );
}
