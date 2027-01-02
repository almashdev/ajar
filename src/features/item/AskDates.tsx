'use client';
import { DateRangeField } from '@almash/kit/ui/date-field';
import { useState } from 'react';
import { money } from '@/lib/format';
import { shift } from './calendar';
import { estimate, type ShopRates } from './estimate';

/** First and last day for a request to a rental shop, with what the shop's own published prices come to. Always called an estimate. */
export function AskDates({ rates, min, start: s0, end: e0 }: { rates: ShopRates; min: string; start: string; end: string }) {
  const [start, setStart] = useState(s0), [end, setEnd] = useState(e0), est = estimate(rates, start, end);
  const quick: Array<[string, string, string]> = [['One day', shift(min, 1), shift(min, 1)], ['The weekend', s0, e0], ['A week', shift(min, 1), shift(min, 7)]];
  return (
    <>
      <div className="quick" role="group" aria-label="Quick choice of days">{quick.map(([w, a, b]) => <button key={w} type="button" aria-pressed={a === start && b === end} onClick={() => { setStart(a); setEnd(b); }}>{w}</button>)}</div>
      <div className="grid2">
        <DateRangeField min={min} required start={start} end={end} onChange={({ from, to }) => { setStart(from); setEnd(from && from !== start && (!to || to < from) ? from : to); }} />
      </div>
      <div className="ip-est" aria-live="polite" data-testid="estimate">{est ? <><p><span>Estimate</span> <b>{money(est.cents)}</b></p><p className="small muted">{est.how}, before tax and any deposit.</p></> : null}</div>
    </>
  );
}
