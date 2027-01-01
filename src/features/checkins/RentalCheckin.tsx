import { stop } from '@almash/kit/time';
import { Form } from '@/features/forms/Form';
import { day, when } from '@/lib/format';
import { checkinPick } from '@/server/actions/trust';
import { PhotoForm, VisitPhotos } from '@/features/uploads/parts';

// The monthly check-in visit card on a long rental (0086): the renter picks a time; the lister looks the item over with them,
// adds photos and answers the checklist. Never required, never charged.
export interface CheckinView {
  role: 'lister' | 'renter'; settings: { enabled: boolean; interval_days: number; checklist: string[]; photo_min: number; place_text: string };
  visits: Array<{ id: string; seq: number; status: string; due_on: string; slot_at: string | null; done_at: string | null; damage_found: boolean | null }>;
  next: { id: string; seq: number; status: string; due_on: string; slot_at: string | null; slots: string[] } | null; photos: Array<{ id: string; visit_id: string; key: string }>;
}

export function RentalCheckin({ c, href }: { c: CheckinView; /** the rental's page */ href: string }) {
  const next = c.next;
  const photos = next ? c.photos.filter((p) => p.visit_id === next.id) : [];
  const done = c.visits.filter((v) => v.status === 'done');
  return (
    <section id="checkin" className="card" data-guide="rental-checkin">
      <h2>Monthly check-in visit</h2>
      <p className="muted">On a long rental, the lister looks the item over with the renter about every {c.settings.interval_days} days: {c.settings.place_text.toLowerCase()}. About 15 minutes, never charged.</p>
      {next ? <p>{next.slot_at ? <>Booked for <strong>{stop(when(next.slot_at))}</strong></> : <>The next one is due around <strong>{day(next.due_on)}</strong>.</>}</p> : <p>No check-in visit is open right now.</p>}
      {next && c.role === 'renter' && next.slots.length > 0 ? (
        <Form action={checkinPick} submit={next.slot_at ? 'Change the time' : 'Book this time'} guide="checkin-pick">
          <input type="hidden" name="visit" value={next.id} />
          <label className="field"><span>A time</span><select name="at" defaultValue={next.slot_at ?? next.slots[0]}>{next.slots.map((t) => <option key={t} value={t}>{when(t)}</option>)}</select></label>
        </Form>) : null}
      {next && c.role === 'renter' && next.slots.length === 0 ? <p className="muted">Times open five days before the check-in visit is due. Message the lister for another day.</p> : null}
      {next && c.role === 'lister' ? <>
        <h3>Photos ({photos.length}; at least {c.settings.photo_min})</h3>
        {photos.length ? <ul className="thumbs">{photos.map((p) => <li key={p.id}><img src={`/media/${p.key}`} alt="Check-in visit photo" width={120} height={120} loading="lazy" /></li>)}</ul> : null}
        <VisitPhotos visit={next.id} keys={photos.map((p) => p.key)} />
        <h3>Checklist</h3>
        <PhotoForm what="checkin" group={`checkin:${next.id}`} label="The check-in visit" href={href} submit="The check-in visit is done" guide="checkin-done"
          needs={[{ have: photos.length, min: c.settings.photo_min }]}>
          <input type="hidden" name="id" value={next.id} />
          {c.settings.checklist.map((item) => <fieldset key={item} className="field"><input type="hidden" name="item" value={item} /><legend>{item}</legend>
            <label><input type="radio" name={`ok:${item}`} value="yes" required /> Yes</label> <label><input type="radio" name={`ok:${item}`} value="no" /> No</label></fieldset>)}
          <label className="field"><span><input type="checkbox" name="damage" /> I found damage</span></label>
          <label className="field"><span>What you found (a No or damage goes to our Trust and safety team)</span><textarea name="notes" rows={3} maxLength={2000} /></label>
        </PhotoForm>
      </> : null}
      {done.length ? <p className="muted">Done: {done.map((v) => when(v.done_at)).join(', ')}{done.some((v) => v.damage_found) ? '. Damage was noted.' : '.'}</p> : null}
    </section>
  );
}
