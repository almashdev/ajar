'use client';
import { DateRangeField } from '@almash/kit/ui/date-field';
import { useState } from 'react';
import { PICK } from './words';

/** The days for a kind (REQ-053). A plain GET form: the answer is the page of the item we picked. */
export function PickForm({ kind, start: s0, end: e0, min }: { kind: string; start: string; end: string; min: string }) {
  const [start, setStart] = useState(s0), [end, setEnd] = useState(e0);
  return (
    <form action={PICK} className="card stack" data-testid="pick-form">
      <input type="hidden" name="kind" value={kind} />
      <div className="grid2">
        <DateRangeField min={min} required start={start} end={end} onChange={({ from, to }) => { setStart(from); setEnd(from && from !== start && (!to || to < from) ? from : to); }} />
      </div>
      <button className="btn btn--primary">Show me the pick</button>
    </form>
  );
}
