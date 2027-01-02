'use client';
import { useState } from 'react';
import { DateRangeField } from '@almash/kit/ui/date-field';

/** First day and last day: no day in the past, and the last day follows the first, so nobody sends days that cannot be. */
export function DateFields({ min, start = '', end = '' }: { min: string; start?: string; end?: string }) {
  const [v, setV] = useState({ from: start, to: end || start });
  return (
    <div className="grid2">
      <DateRangeField min={min} required start={v.from} end={v.to} onChange={({ from, to }) => setV((o) => ({ from, to: from && from !== o.from && (!to || to < from) ? from : to }))} />
    </div>
  );
}
