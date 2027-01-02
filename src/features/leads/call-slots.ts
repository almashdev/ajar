import { clockWords } from '../../lib/dates.ts';

export interface CallSlots { on: boolean; minutes: number; slots: string[] }
const zone = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', ...o });
const LONG = zone({ weekday: 'long', month: 'long', day: 'numeric' }), HM = zone({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** The open times by day, in Toronto time. */
export function slotDays(slots: readonly string[]): Array<{ day: string; times: Array<{ at: string; label: string }> }> {
  const out = new Map<string, Array<{ at: string; label: string }>>();
  for (const at of slots) { const d = new Date(at), [h, m] = HM.format(d).split(':').map(Number), day = LONG.format(d); out.set(day, [...(out.get(day) ?? []), { at, label: clockWords(h! * 60 + m!) }]); }
  return [...out].map(([day, times]) => ({ day, times }));
}
