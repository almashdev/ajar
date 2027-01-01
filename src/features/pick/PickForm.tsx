'use client';
import { useState } from 'react';
import { PICK } from './words';

/** The days for a kind (REQ-053). A plain GET form: the answer is the page of the item we picked. */
export function PickForm({ kind, start: s0, end: e0, min }: { kind: string; start: string; end: string; min: string }) {
  const [start, setStart] = useState(s0), [end, setEnd] = useState(e0);
  return (
    <form action={PICK} className="card stack" data-testid="pick-form">
      <input type="hidden" name="kind" value={kind} />
      <div className="grid2">
        <label className="field"><span>First day</span><input type="date" name="start" min={min} required value={start} onChange={(e) => { const v = e.target.value; setStart(v); if (v && (!end || end < v)) setEnd(v); }} /></label>
        <label className="field"><span>Last day</span><input type="date" name="end" min={start || min} required value={end} onChange={(e) => setEnd(e.target.value)} /></label>
      </div>
      <button className="btn btn--primary">Show me the pick</button>
    </form>
  );
}
