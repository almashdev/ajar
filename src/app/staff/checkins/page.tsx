import Link from 'next/link';
import { asStaff, requireStaff } from '@/server/staff';
import { Do } from '@/features/staff/ui';
import { day, when } from '@/lib/format';

// Monthly check-in visits on long rentals (0086): a rental of 28 days or more gets a short check of the item about every 30
// days. The renter picks a time; the lister does it. Support and Trust and safety see what is booked, waiting and late.
type Visit = { id: string; seq: number; due_on: string; status: string; bucket: 'booked' | 'due' | 'overdue' | 'done'; slot_at: string | null; done_at: string | null; damage_found: boolean | null; number: string; title: string; request_id: string };
type Q = { settings: { enabled: boolean; min_nights: number; interval_days: number; lead_days: number; day_start: number; day_end: number; photo_min: number; checklist: string[] }; visits: Visit[] };
const TITLE = { booked: 'Booked', overdue: 'Overdue', due: 'Waiting for a time', done: 'Done in the last 30 days' } as const;
export const metadata = { title: 'Check-in visits' };
export default async function Checkins() {
  const st = await requireStaff('/staff/checkins');
  const q = await asStaff<Q>('staff_read', 'checkin_queue', {});
  return (<>
    <h1>Check-in visits</h1>
    <p className="muted">Long rentals get a short check about every {q.settings.interval_days} days. Renters are asked, never charged.{q.settings.enabled ? '' : ' Check-in visits are switched off.'}</p>
    {q.visits.length === 0 ? <p className="muted">No check-in visit in the next week. Each appears five days before it is due.</p> : (['booked', 'overdue', 'due', 'done'] as const).map((b) => {
      const list = q.visits.filter((v) => v.bucket === b);
      return list.length ? <section key={b} className="card"><h2 style={{ marginTop: 0 }}>{TITLE[b]} ({list.length})</h2>
        <ul className="list">{list.map((v) => <li key={v.id}><Link href={`/staff/checkins/${v.id}`}>{v.title}</Link> <span className="muted">rental {v.number}, check-in visit {v.seq}, {b === 'booked' ? when(v.slot_at) : b === 'done' ? when(v.done_at) : `due ${day(v.due_on)}`}{v.damage_found ? ', damage noted' : ''}</span></li>)}</ul></section> : null;
    })}
    {st.role === 'admin' ? <section className="card"><h2 style={{ marginTop: 0 }}>Settings</h2>
      <Do name="checkin_settings" label="Save the settings" done="Saved.">
        <label className="field"><span><input type="checkbox" role="switch" className="switch" name="enabled" defaultChecked={q.settings.enabled} /> Check-in visits are on</span></label>
        <label className="field"><span>Days a rental needs</span><input type="number" inputMode="numeric" name="min_nights" min={7} max={365} defaultValue={q.settings.min_nights} /></label>
        <label className="field"><span>Days between check-in visits</span><input type="number" inputMode="numeric" name="interval_days" min={7} max={120} defaultValue={q.settings.interval_days} /></label>
        <label className="field"><span>Photos needed</span><input type="number" inputMode="numeric" name="photo_min" min={0} max={12} defaultValue={q.settings.photo_min} /></label>
        <label className="field"><span>Checklist, one line each</span><textarea name="checklist" rows={5} defaultValue={q.settings.checklist.join('\n')} /></label>
      </Do></section> : null}
  </>);
}
