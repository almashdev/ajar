import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { STATUS_WORDS, dayRange } from '@/lib/format';
import { requireAccount } from '@/server/account';
import { Form } from '@/features/forms/Form';
import { calendarSet } from '@/server/actions/listing';
import { todayIso } from '@/lib/dates';

// The lister's calendar: rentals that hold days, days blocked for a listing, and closed days (a date, a range or a
// weekday) for one listing or for everything they list. Pickups and returns cannot fall on a closed day.
export const metadata = privateMeta('My calendar');
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
interface Cal { listings: Array<{ id: string; title: string; units: number; status: string }>; blocks: Array<{ id: string; title: string; start_date: string; end_date: string; units: number; note: string | null }>;
  closed: Array<{ id: string; title: string | null; kind: string; start_date: string | null; end_date: string | null; weekday: number | null; note: string | null }>; rentals: Array<{ id: string; number: string; title: string; start_date: string; end_date: string; units: number; status: string }> }
export default async function Calendar() {
  const a = await requireAccount('/account/calendar');
  const c = await api<Cal>('calendar_mine', { account_id: a.id });
  const today = todayIso();
  const pick = <label className="field"><span>Listing</span><select name="listing_id" required defaultValue="">{<option value="">Choose a listing</option>}{c.listings.map((l) => <option key={l.id} value={l.id}>{l.title || 'Untitled draft'}</option>)}</select></label>;
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <p><Link href="/account">Back to my account</Link></p>
      <h1>My calendar</h1>
      <h2>Rentals that hold days</h2>
      {c.rentals.length ? <ul className="plain stack">{c.rentals.map((r) => <li key={r.id}><Link href={`/account/requests/${r.id}`}>{r.number}</Link> · {r.title} · {dayRange(r.start_date, r.end_date)}{r.units > 1 ? ` · ${r.units} items` : ''} · {STATUS_WORDS[r.status] ?? r.status}</li>)}</ul> : <p className="muted">No rentals hold days right now.</p>}
      <h2>Blocked days</h2>
      {c.blocks.length ? <ul className="plain stack" data-testid="blocks">{c.blocks.map((b) => <li key={b.id} className="row">{b.title} · {dayRange(b.start_date, b.end_date)}{b.units > 1 ? ` · ${b.units} items` : ''}{b.note ? ` · ${b.note}` : ''}
        <Form action={calendarSet} submit="Unblock" variant="ghost sm" className=""><input type="hidden" name="what" value="unblock" /><input type="hidden" name="id" value={b.id} /></Form></li>)}</ul> : <p className="muted">Nothing is blocked.</p>}
      <div className="card"><Form action={calendarSet} submit="Block these days" testId="block-form"><input type="hidden" name="what" value="block" />{pick}
        <div className="grid2"><label className="field"><span>First day</span><input type="date" name="start" min={today} required /></label><label className="field"><span>Last day</span><input type="date" name="end" min={today} required /></label></div>
        <div className="grid2"><label className="field"><span>How many to block</span><input type="number" inputMode="numeric" name="units" min={1} defaultValue={1} required /></label><label className="field"><span>Note for me (optional)</span><input type="text" name="note" maxLength={200} /></label></div></Form></div>
      <h2>Closed days</h2>
      {c.closed.length ? <ul className="plain stack" data-testid="closed">{c.closed.map((d) => <li key={d.id} className="row">{d.title ?? 'Everything I list'} · {d.kind === 'weekday' ? `Every ${DAYS[d.weekday ?? 0]}` : d.kind === 'range' ? dayRange(d.start_date ?? '', d.end_date ?? '') : dayRange(d.start_date ?? '', d.start_date ?? '')}{d.note ? ` · ${d.note}` : ''}
        <Form action={calendarSet} submit="Open again" variant="ghost sm" className=""><input type="hidden" name="what" value="open" /><input type="hidden" name="id" value={d.id} /></Form></li>)}</ul> : <p className="muted">No closed days.</p>}
      <div className="card"><Form action={calendarSet} submit="Add closed days" testId="closed-form"><input type="hidden" name="what" value="close" />
        <label className="field"><span>For</span><select name="listing_id" defaultValue=""><option value="">Everything I list</option>{c.listings.map((l) => <option key={l.id} value={l.id}>{l.title || 'Untitled draft'}</option>)}</select></label>
        <label className="field"><span>Closed</span><select name="kind" defaultValue="weekday"><option value="weekday">Every week on a day</option><option value="date">One day</option><option value="range">A range of days</option></select></label>
        <label className="field"><span>Weekday (for every week)</span><select name="weekday" defaultValue="0">{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></label>
        <div className="grid2"><label className="field"><span>Day or first day</span><input type="date" name="start" min={today} /></label><label className="field"><span>Last day (for a range)</span><input type="date" name="end" min={today} /></label></div>
        <label className="field"><span>Note (optional)</span><input type="text" name="note" maxLength={120} /></label>
        <p className="small muted">Pickups and returns cannot fall on a closed day. Closed days inside a rental are not charged.</p></Form></div>
    </div>
  );
}
