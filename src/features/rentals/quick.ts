// The day choices one tap away on the rent form. Only ones the item can do: the shortest rental is met, the days are
// free and the item is available by then.
export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export interface QuickDays { label: string; start: string; end: string }
export function quickDays({ today, minDays, from, booked, closed = [] }: { today: string; minDays: number; from: string | null; booked: Array<{ from: string; to: string }>; /** no pickup or return on these */ closed?: Array<{ from: string; to: string }> }): QuickDays[] {
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay(); // 0 is Sunday
  const make = (label: string, start: string, days: number): QuickDays => ({ label, start, end: addDays(start, Math.max(days, minDays) - 1) });
  const sat = addDays(today, dow === 6 ? 0 : 6 - dow), tomorrow = addDays(today, 1);
  const all = [make('Tomorrow', tomorrow, 1), ...(dow === 0 ? [] : [make('This weekend', sat, 2)]), make('Next weekend', dow === 0 ? sat : addDays(sat, 7), 2), make('A week', tomorrow, 7)];
  return all.filter((q) => (!from || q.start >= from) && !booked.some((b) => b.from <= q.end && b.to >= q.start) && !closed.some((c) => (c.from <= q.start && q.start <= c.to) || (c.from <= q.end && q.end <= c.to)));
}
