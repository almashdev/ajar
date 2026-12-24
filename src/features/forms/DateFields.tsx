'use client';
import { useRef } from 'react';

/** First day and last day: no day in the past, and the last day follows the first, so nobody sends days that cannot be. */
export function DateFields({ min, start = '', end = '' }: { min: string; start?: string; end?: string }) {
  const last = useRef<HTMLInputElement>(null);
  return (
    <div className="grid2">
      <label className="field"><span>First day</span><input type="date" name="start" min={min} defaultValue={start} required
        onChange={(e) => { const l = last.current, v = e.target.value; if (!l || !v) return; l.min = v; if (!l.value || l.value < v) l.value = v; }} /></label>
      <label className="field"><span>Last day</span><input ref={last} type="date" name="end" min={start || min} defaultValue={end || start} required /></label>
    </div>
  );
}
