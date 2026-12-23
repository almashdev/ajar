'use client';
import { useId, useState } from 'react';
import { earned, paybackMonths, START_DAYS } from './estimate';
import { money } from '@/lib/format';

// The owner earnings calculator (a calculator for any item). The browser does the maths from
// numbers the page gives it: the day price starts at the estimate, the commission is the live setting. Not a promise.
export function OwnerCalc({ name, dayCents, buyCents, commissionPercent, liveMedianCents }: { name: string; dayCents: number; buyCents: number | null; commissionPercent: number; liveMedianCents?: number | null }) {
  const id = useId();
  const [days, setDays] = useState(START_DAYS);
  const [price, setPrice] = useState(Math.round(dayCents / 100));
  const e = earned({ daysPerMonth: days, dayCents: Math.max(1, price) * 100, commissionPercent });
  const back = paybackMonths(buyCents, e.netCents);
  return (
    <section className="card" aria-labelledby={`${id}-h`} data-testid="owner-calc" data-calc={`${dayCents},${commissionPercent},${buyCents ?? ''}`}>
      <h2 id={`${id}-h`}>What could you earn renting out your {name.toLowerCase()}?</h2>
      <div className="toolbar">
        <label className="field"><span>Price a day (CAD)</span><input type="number" inputMode="numeric" min={1} max={100000} value={price} onChange={(ev) => setPrice(Math.min(100000, Math.max(0, Number(ev.target.value) || 0)))} data-testid="calc-price" /></label>
        <label className="field"><span>Days rented in a month: {days}</span><input type="range" min={1} max={30} value={days} onChange={(ev) => setDays(Number(ev.target.value))} data-testid="calc-days" /></label>
      </div>
      <ul className="facts" aria-live="polite">
        <li><b>{money(e.grossCents)}</b>rental income a month</li>
        <li><b>{money(e.feeCents)}</b>Ajar commission ({commissionPercent}%)</li>
        <li><b data-testid="calc-net">{money(e.netCents)}</b>you keep a month</li>
        <li><b>{money(e.yearCents)}</b>you keep over a year at this pace</li>
        {back ? <li><b>{back} {back === 1 ? 'month' : 'months'}</b>to earn back a typical new price of {money(buyCents)}</li> : null}
      </ul>
      <p className="muted small">This is an estimate, not a promise. It starts from our estimated day price{liveMedianCents ? ` (live listings nearby ask a typical ${money(liveMedianCents)} a day)` : ''} and {START_DAYS} rented days a month; real earnings depend on your price, your area and how often people ask. Listing is free.</p>
    </section>
  );
}
