import Link from 'next/link';
import { Do, Table } from '@/features/staff/ui';
import { when, sayPhone } from '@/lib/format';
import { CALL_TOPICS, WEEKDAYS } from './names';

export interface Calls { on: boolean; hours: Array<{ weekday: number; opens: string; closes: string }>; rows: Array<{ id: string; lead_id: string; name: string | null; phone: string | null; topic: string; note: string | null; starts_at: string; owner: string | null }> }
export const callsOff = 'People cannot book a call now. An Admin switches it on in Settings (Let people book a call with us).';
/** Booked calls and the weekly hours they fall in (0292). Support and an Admin set the hours. */
export function CallDesk({ d, hours }: { d: Calls; hours: boolean }) {
  return (
    <>
      {d.on ? null : <p className="muted">{callsOff}</p>}
      <Table label="Booked calls" empty="No call is booked." head={['When', 'Who', 'Phone', 'About', 'Owner', '']} rows={d.rows.map((m) => [when(m.starts_at), <Link key="l" href={`/staff/leads/${m.lead_id}`}>{m.name ?? 'No name'}</Link>, m.phone ? sayPhone(m.phone) : '', <span key="a">{CALL_TOPICS[m.topic]}{m.note ? <><br /><span className="small muted">{m.note.slice(0, 160)}</span></> : null}</span>, m.owner ?? 'Nobody yet',
        <Do key="c" name="meeting_do" values={{ do: 'cancel', id: m.id }} label="Cancel" variant="ghost sm" done="Cancelled. They get an email." confirm="Cancel this call? They get an email with a link to choose another time." />])} />
      <h2>When we take calls</h2>
      {hours ? <Do name="meeting_do" values={{ do: 'hours' }} label="Save the hours" done="Saved."><p className="small muted">Toronto time, for example 09:00 to 17:00. Leave a day empty when nobody calls. Closed days are left out.</p>
        {WEEKDAYS.map((w, n) => { const h = d.hours.find((x) => x.weekday === n); return <fieldset className="call-day" key={w}><legend>{w}</legend><label className="field"><span>From</span><input type="time" name={`opens_${n}`} defaultValue={h?.opens} /></label><label className="field"><span>To</span><input type="time" name={`closes_${n}`} defaultValue={h?.closes} /></label></fieldset>; })}</Do>
        : <ul>{d.hours.length ? d.hours.map((h) => <li key={h.weekday}>{WEEKDAYS[h.weekday]}, {h.opens} to {h.closes}</li>) : <li>No hours yet. Support sets them.</li>}</ul>}
    </>
  );
}
