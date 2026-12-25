'use client';
// The days somebody chooses on an item page. The calendar and the form stand in two columns, so they share them here.
export interface Days { start: string; end: string }
const heard = new Set<(d: Days) => void>();
export const sayDays = (d: Days): void => heard.forEach((f) => f(d));
export const onDays = (f: (d: Days) => void): (() => void) => { heard.add(f); return () => { heard.delete(f); }; };
