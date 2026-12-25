'use client';
import { useState } from 'react';
import Link from 'next/link';
import { earned, START_DAYS } from '@/features/seo/estimate';
import { CatIcon } from '@/features/site/CatIcon';
import { money } from '@/lib/format';

// "What could it earn?" on the home page and List your items: pick something you own, move the days, see what you keep. The day
// prices are the catalogue's own estimates and the commission is the live setting; both are named as estimates. The app draws
// its own form in this place (data-form, src/server/mobile-views/public/pages.ts).
export interface EarnItem { slug: string; name: string; category: string; dayCents: number; commissionPercent: number }
export function EarnCalc({ items, full = false }: { items: EarnItem[]; full?: boolean }) {
  const [slug, setSlug] = useState(items[0]?.slug ?? '');
  const [days, setDays] = useState(START_DAYS);
  const it = items.find((x) => x.slug === slug) ?? items[0];
  if (!it) return null;
  const e = earned({ daysPerMonth: days, dayCents: it.dayCents, commissionPercent: it.commissionPercent });
  return (
    <div className="earn" data-testid="earn-calc" data-form="earn">
      <div className="earn-in">
        <fieldset className="earn-pick"><legend>I have a</legend>{items.map((x) => <label key={x.slug}><input type="radio" name="earn-item" value={x.slug} checked={x.slug === it.slug} onChange={() => setSlug(x.slug)} /><span><CatIcon id={x.category} size={28} />{x.name}</span></label>)}</fieldset>
        <label className="field"><span>Rented {days} {days === 1 ? 'day' : 'days'} a month</span><input type="range" min={1} max={20} value={days} onChange={(ev) => setDays(Number(ev.target.value))} /></label>
      </div>
      <div className="earn-out" aria-live="polite">
        <span>You could keep about</span><b data-testid="earn-net">{money(Math.round(e.netCents / 100) * 100)}</b><span>a month, {money(Math.round(e.yearCents / 100) * 100)} a year</span>
        <small>At an estimated {money(it.dayCents)} a day, less Ajar&rsquo;s usual {it.commissionPercent}% commission. An estimate, not a promise.{full ? <> <Link href={`/earn/${it.slug}`}>See how we work it out</Link>.</> : null}</small>
        <Link className="btn btn--primary amber" href="/account/listings/new">List mine, free</Link>
      </div>
    </div>
  );
}
