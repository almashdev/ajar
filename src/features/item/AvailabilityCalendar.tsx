'use client';
import { useEffect, useState } from 'react';
import { usePhoneBox } from '@almash/kit/leads/gate';
import { shortDate } from '@/lib/dates';
import { addMonths, dayState, monthDays, monthName, pick, within, type Calendar, type DaysChosen } from './calendar';
import { onDays, sayDays } from './days';

// The days an item is available: two months beside each other on a wide screen, one on a phone. A press chooses days and the rent form
// beside it takes them (and the other way round). `cal` is null for an item of a shop: we do not know its calendar and say so.
const OPEN_MONTHS = 3;
const WEEK = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const WORD = { past: 'not open', booked: 'taken', closed: 'available, no pickup or return', free: 'available' } as const;
export function AvailabilityCalendar({ cal, today, from = null, minDays = 1, unit = 'day', choose = true }: { cal: Calendar; today: string; from?: string | null; minDays?: number; unit?: string; /** a press fills the rent form */ choose?: boolean }) {
  const first = today.slice(0, 7), last = cal.until.slice(0, 7);
  const [ym, setYm] = useState(from && from > today && from.slice(0, 7) <= last ? from.slice(0, 7) : first);
  const [sel, setSel] = useState<DaysChosen>({ start: '', end: '' });
  const [said, setSaid] = useState('');
  // the first months are open to everyone; a later one asks a visitor for a number once (a member is never asked)
  const { ask, box } = usePhoneBox();
  const later = () => { const to = addMonths(ym, 1), go = () => setYm(to); if (choose && to >= addMonths(first, OPEN_MONTHS)) ask('dates', go); else go(); };
  useEffect(() => onDays((d) => { setSel(d); if (d.start >= today && d.start <= cal.until) setYm(d.start.slice(0, 7)); }), [today, cal.until]);
  const press = (d: string) => {
    const next = pick(d, sel, cal, minDays);
    if (!next) { setSaid(within(d, cal.closed) ? 'No pickup or return on that day. Choose another.' : sel.start && !sel.end ? 'Those days are not all available. Choose another last day.' : 'That day is taken. Choose another.'); return; }
    setSel(next); sayDays(next);
    setSaid(next.end ? `${shortDate(next.start)} to ${shortDate(next.end)}. ` : `From ${shortDate(next.start)}. Now choose the last ${unit}.`);
  };
  const month = (m: string, second: boolean) => (
    <div className={`cal-m${second ? ' cal-m--2' : ''}`} key={m}>
      <h3 aria-live={second ? undefined : 'polite'}>{monthName(m)}</h3>
      <div className="cal-g">
        {WEEK.map((w) => <span key={w} className="cal-w" aria-hidden="true">{w}</span>)}
        {monthDays(m).map((d, i) => {
          if (!d) return <span key={`x${i}`} />;
          const s = dayState(d, cal, today, from), on = sel.start === d || sel.end === d, mid = Boolean(sel.end) && d > sel.start && d < sel.end, off = s === 'past' || s === 'booked';
          const n = Number(d.slice(8)), cls = `cal-d cal-d--${s}${on ? ' on' : mid ? ' mid' : ''}${d === today ? ' now' : ''}`, label = `${shortDate(d)}, ${WORD[s]}`;
          return choose && !off ? <button key={d} type="button" className={cls} aria-label={label} aria-pressed={on || mid} onClick={() => press(d)}>{n}</button> : <span key={d} className={cls} title={s === 'past' ? undefined : label}><span aria-hidden="true">{n}</span><span className="sr-only">{label}</span></span>;
        })}
      </div>
    </div>);
  return (
    <div className="cal" data-testid="calendar">
      <div className="cal-nav"><button type="button" aria-label="Earlier month" disabled={ym <= first} onClick={() => setYm(addMonths(ym, -1))}><Arrow left /></button><button type="button" aria-label="Later month" disabled={ym >= last} onClick={later}><Arrow /></button></div>
      <div className="cal-ms">{month(ym, false)}{ym < last ? month(addMonths(ym, 1), true) : null}</div>
      <p className="cal-key small muted"><span><i className="k-free" />Available</span><span><i className="k-booked" />Taken</span>{cal.closed.length ? <span><i className="k-closed" />No pickup or return</span> : null}{minDays > 1 ? <span>At least {minDays} {unit}s</span> : null}</p>
      <p className="small cal-said" role="status">{said || (choose ? `Choose the first and the last ${unit} here, and see the full price at once.` : '')}{sel.end ? <> <a href="#rent">See the full price</a></> : null}</p>
      {box}
    </div>
  );
}
export const Arrow = ({ left = false }: { left?: boolean }) => <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={left ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} /></svg>;
