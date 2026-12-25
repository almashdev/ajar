'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { publishListing, removePhoto, coverPhoto, saveListing, sendCar, saveRentalSettings, updatePhoto, pauseListing, duplicateListing, type Mine } from '@/server/actions/listing';
import { Form } from '@/features/forms/Form';
import { resizePhoto } from './resize';
import { PriceSuggest } from './PriceSuggest';
import { AddressField } from '@/features/addresses/AddressField';
import { CAR_AGREE, CAR_STATE } from '@/features/cars/pick';
import { completeness } from '@/features/item/facts';
import { STATUS_WORDS, REVIEW_WORDS, dayWord } from '@/lib/format';

// One page, sections, autosave as a draft (a reload keeps everything), photos from the phone's camera or library,
// an alt-text field per photo, and the list of what is still missing beside Publish.
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const dollars = (c: unknown) => (typeof c === 'number' ? (c / 100).toFixed(c % 100 ? 2 : 0) : '');
export function ListingEditor({ initial, categories, places, maxPhotos, verified, canSend }: { /** cars can be sent to CarmaCars.ca from here */ canSend: boolean; initial: Mine; categories: Array<[string, string]>; places: Array<[string, string]>; maxPhotos: number; verified: boolean }) {
  const router = useRouter();
  const [l, setL] = useState<Mine>(initial);
  const [v, setV] = useState<Record<string, string>>({
    title: str(initial.title), category_id: str(initial.category_id), place_id: str(initial.place_id), condition: str(initial.condition), description: str(initial.description), included: str(initial.included), rules: str(initial.rules),
    price_day: dollars(initial.price_day_cents), price_week: dollars(initial.price_week_cents), price_month: dollars(initial.price_month_cents), min_days: str(initial.min_days || 1), available_from: str(initial.available_from), pickup_address: str(initial.pickup_address), pickup_postal: str(initial.pickup_postal)
  });
  const [saved, setSaved] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [missing, setMissing] = useState<string[]>(initial.status === 'draft' ? [] : initial.missing);
  const [busy, setBusy] = useState(false);
  const [car, setCar] = useState(false);
  const [uploading, setUploading] = useState(0);
  const dirty = useRef<Record<string, string>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = useCallback(async () => {
    const fields = dirty.current; dirty.current = {};
    if (!Object.keys(fields).length) return true;
    setSaved('Saving');
    const r = await saveListing(l.id, fields);
    if (!r.ok || !r.listing) { setSaved(''); setMsg({ ok: false, text: r.message ?? 'That did not save. Try again.' }); dirty.current = { ...fields, ...dirty.current }; return false; }
    setL(r.listing); setSaved('Saved as you type'); setMsg(null);
    return true;
  }, [l.id]);
  const set = (k: string, val: string) => {
    setV((o) => ({ ...o, [k]: val })); dirty.current[k] = val;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 900);
  };
  useEffect(() => { const on = () => { void flush(); }; window.addEventListener('pagehide', on); return () => window.removeEventListener('pagehide', on); }, [flush]);

  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    setMsg(null);
    for (const file of Array.from(files)) {
      if (l.photos.length + uploading >= maxPhotos) { setMsg({ ok: false, text: `A listing holds up to ${maxPhotos} photos.` }); break; }
      if (file.size > 25 * 1024 * 1024) { setMsg({ ok: false, text: `${file.name} is larger than 25 MB. Choose a smaller photo.` }); continue; }
      setUploading((n) => n + 1);
      try {
        const body = await resizePhoto(file);
        const res = await fetch(`/api/upload?listing=${l.id}`, { method: 'POST', body, headers: { 'content-type': 'application/octet-stream' } });
        const j = (await res.json().catch(() => ({ ok: false, message: 'The photo could not be saved. Try again.' }))) as { ok: boolean; message?: string; id?: string; key?: string };
        if (!j.ok || !j.id || !j.key) setMsg({ ok: false, text: `${file.name}: ${j.message ?? 'not saved'}` });
        else setL((o) => ({ ...o, photos: [...o.photos, { id: j.id!, key: j.key!, alt: '', sort: o.photos.length }] }));
      } catch { setMsg({ ok: false, text: 'The upload did not finish. Check your connection and try again.' }); }
      setUploading((n) => n - 1);
    }
    router.refresh();
  }
  async function dropPhoto(id: string) {
    const r = await removePhoto(id);
    if (!r.ok) { setMsg({ ok: false, text: r.message ?? 'Not removed.' }); return; }
    setL((o) => ({ ...o, photos: o.photos.filter((p) => p.id !== id) }));
  }
  async function makeCover(id: string) {
    const first = Math.min(...l.photos.map((p) => p.sort)), r = await coverPhoto(id, first);
    if (!r.ok) { setMsg({ ok: false, text: r.message ?? 'Not changed.' }); return; }
    setL((o) => ({ ...o, photos: [...o.photos.filter((p) => p.id === id).map((p) => ({ ...p, sort: first - 1 })), ...o.photos.filter((p) => p.id !== id)] }));
  }
  async function agree(fd: FormData) {
    if (!(await flush())) return { ok: false, message: 'Your last change did not save. Try again.' };
    const r = await sendCar(fd);
    if (r.listing) setL(r.listing);
    return r;
  }
  async function publish() {
    setBusy(true); setCar(false); setMsg(null); setMissing([]);
    if (!(await flush())) { setBusy(false); return; }
    const r = await publishListing(l.id);
    setBusy(false);
    if (r.missing?.length) { setMissing(r.missing); return; }
    if (r.ok && r.go) { router.push(r.go); return; }
    if (r.status === 'car') { setCar(true); setL((o) => ({ ...o, status: 'draft' })); return; }
    if (r.status) setL((o) => ({ ...o, status: r.status === 'forbidden' ? 'draft' : r.status! }));
    setMsg({ ok: r.ok, text: r.message ?? '' });
    router.refresh();
  }
  const live = l.status === 'published', stay = v.category_id === 'stays';
  // what a draft still needs, kept current by every save; photos are counted here because they upload on their own
  const toGo = l.status === 'draft' ? l.missing.filter((m) => !(/photo/i.test(m) && l.photos.length > 0)) : [];
  const attrs = (l.attributes ?? []) as Array<{ value: string | null }>;
  const meter = completeness({ title: v.title ?? '', photos: l.photos.length, description: v.description ?? '', included: v.included ?? '', rules: v.rules ?? '', price_day: Boolean(v.price_day) || l.sale_mode === 'sell', price_week: Boolean(v.price_week), condition: Boolean(v.condition), attributes: attrs.filter((x) => x.value).length, attributes_of: attrs.length, delivers: l.delivery_km != null || Boolean(l.ship_profile_id) });
  return (
    <div data-testid="listing-editor">
      <div className="meter" data-testid="completeness"><p><b>{meter.done === meter.of ? 'This listing says everything renters ask for' : `${meter.done} of ${meter.of} things renters look for`}</b></p>
        <progress value={meter.done} max={meter.of} aria-label="How complete this listing is" />
        {meter.next.length ? <details><summary>What to add</summary><ul>{meter.next.map((x) => <li key={x}>{x}</li>)}</ul></details> : null}</div>
      <p><span className={`badge ${live ? 'ok' : 'warn'}`}>{STATUS_WORDS[l.status] ?? l.status}</span> {l.status === 'review' && l.review_reason ? <span className="small muted">{REVIEW_WORDS[l.review_reason] ?? ''}</span> : null}
        {live && l.slug ? <> <a href={`/listing/${l.slug}`}>See it on Ajar</a></> : null}</p>
      {!verified ? <p className="note">Confirm your email before you publish. You can fill everything in now; it is saved as a draft.</p> : null}
      <fieldset><legend>Basics</legend><div className="stack">
        <label className="field"><span>Title</span><input type="text" data-guide="listing-title" value={v.title} maxLength={90} onChange={(e) => set('title', e.target.value)} placeholder="Cordless drill with two batteries" /></label>
        <div className="grid2">
          <label className="field"><span>Category</span><select value={v.category_id} onChange={(e) => set('category_id', e.target.value)}><option value="">Choose a category</option>{categories.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
          <label className="field"><span>Condition</span><select value={v.condition} onChange={(e) => set('condition', e.target.value)}><option value="">Choose one</option><option value="new">New</option><option value="like_new">Like new</option><option value="good">Good</option><option value="well_used">Well used</option></select></label>
        </div>
        <label className="field"><span>Description</span><textarea data-guide="listing-description" value={v.description} maxLength={4000} onChange={(e) => set('description', e.target.value)} placeholder="What it is, what comes with it, what it is good for." /><small>Leave phone numbers and emails out. Renters reach you through Ajar.</small></label>
        <label className="field"><span>What is included (optional)</span><textarea value={v.included} maxLength={1000} rows={3} onChange={(e) => set('included', e.target.value)} placeholder={'Two batteries and the charger\nCarry case\nA set of bits'} data-testid="included-field" /><small>One thing a line. Renters ask this first.</small></label>
      </div></fieldset>
      <fieldset><legend>Photos</legend>
        <ul className="photos">
          {l.photos.map((p, i) => (
            <li key={p.id}>
              <img src={`/media/${p.key}`} alt={p.alt || `${v.title || 'Listing'}, photo ${i + 1}`} width={140} height={140} />
              <label className="field"><span className="small">Describe photo {i + 1}</span><input type="text" defaultValue={p.alt} maxLength={160} placeholder={`${v.title || 'Item'}, photo ${i + 1}`} onBlur={(e) => { void updatePhoto(p.id, e.target.value); }} /></label>
              {i ? <button type="button" className="btn btn--ghost btn--sm ghost sm" onClick={() => void makeCover(p.id)}>Make photo {i + 1} the cover</button> : <span className="small muted">The cover</span>}
              <button type="button" className="btn btn--ghost btn--sm ghost sm" onClick={() => void dropPhoto(p.id)}>Remove photo {i + 1}</button>
            </li>
          ))}
        </ul>
        <label className="addphoto" data-busy={uploading > 0 || undefined}><svg viewBox="0 0 48 48" width="40" height="40" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M16 14l3-5h10l3 5h6a4 4 0 0 1 4 4v17a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4V18a4 4 0 0 1 4-4z" /><path d="M24 20v12M18 26h12" /></svg>
          <span><b aria-live="polite">{uploading ? `Uploading ${uploading === 1 ? '1 photo' : `${uploading} photos`}` : l.photos.length ? 'Add more photos' : 'Take or choose photos'}</b><small>Three or more clear photos work best, up to {maxPhotos}. The first one is the cover.</small></span>
          <input type="file" aria-label="Add photos" accept="image/jpeg,image/png,image/*" multiple onChange={(e) => { void addPhotos(e.target.files); e.target.value = ''; }} data-testid="photo-input" /></label>
      </fieldset>
      <fieldset><legend>Price</legend><div className="grid2">
        <label className="field"><span>Price per {dayWord(v.category_id)} (CAD)</span><input type="number" inputMode="decimal" min="1" step="0.50" value={v.price_day} onChange={(e) => set('price_day', e.target.value)} /></label>
        <label className="field"><span>Price per week (optional)</span><input type="number" inputMode="decimal" min="1" step="0.50" value={v.price_week} onChange={(e) => set('price_week', e.target.value)} /></label>
        <label className="field"><span>Price per month (optional)</span><input type="number" inputMode="decimal" min="1" step="0.50" value={v.price_month} onChange={(e) => set('price_month', e.target.value)} /><small>Longer rentals are priced in months of 30 days, then weeks, then {stay ? 'nights' : 'days'}, and never cost more than the next period up.</small></label>
      </div>
        {v.category_id ? <PriceSuggest id={l.id} unit={dayWord(v.category_id)} onUse={(p) => { set('price_day', p.day); set('price_week', p.week); set('price_month', p.month); }} /> : <p className="small muted">Choose a category to see a suggested price.</p>}</fieldset>
      <fieldset><legend>Availability</legend><div className="grid2">
        <label className="field"><span>Available from (optional)</span><input type="date" value={v.available_from} onChange={(e) => set('available_from', e.target.value)} /></label>
        <label className="field"><span>{stay ? 'Shortest stay, in nights' : 'Shortest rental, in days'}</span><input type="number" inputMode="numeric" min="1" max="30" value={v.min_days} onChange={(e) => set('min_days', e.target.value)} /></label>
      </div></fieldset>
      <fieldset><legend>Rules</legend>
        <label className="field"><span>Rules for renters (optional)</span><textarea value={v.rules} maxLength={2000} onChange={(e) => set('rules', e.target.value)} placeholder="Return it clean. Indoor use only." /></label>
      </fieldset>
      <fieldset><legend>Pickup area</legend><div className="stack">
        <label className="field"><span>Area shown on the listing</span><select value={v.place_id} onChange={(e) => set('place_id', e.target.value)}><option value="">Choose an area</option>{places.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
        <div className="grid2">
          <AddressField listing={l.id} value={v.pickup_address ?? ''} onType={(x) => set('pickup_address', x)}
            onPick={(r) => { delete dirty.current.pickup_address; delete dirty.current.pickup_postal; setV((o) => ({ ...o, pickup_address: r.pickup_address, pickup_postal: r.pickup_postal ?? o.pickup_postal ?? '', place_id: r.place_id ?? o.place_id ?? '' })); }} />
          <label className="field"><span>Postal code (private)</span><input type="text" value={v.pickup_postal} maxLength={12} autoComplete="postal-code" onChange={(e) => set('pickup_postal', e.target.value)} /></label>
        </div>
        <p className="small muted">Only the area is public. Your renter sees the address once a rental is booked.</p>
      </div></fieldset>
      <fieldset data-testid="rental-settings"><legend>Renting options</legend>
        <Form action={saveRentalSettings} submit="Save renting options" busyText="Saving" variant="ghost">
          <input type="hidden" name="id" value={l.id} />
          <div className="grid2">
            <label className="field"><span>How many of this item you have</span><input type="number" inputMode="numeric" name="units" min={1} max={500} defaultValue={Number(l.units ?? 1)} required /></label>
            <label className="field"><span>Alert me when this few are free (optional)</span><input type="number" inputMode="numeric" name="low_units_alert" min={0} max={500} defaultValue={l.low_units_alert === null || l.low_units_alert === undefined ? '' : Number(l.low_units_alert)} /></label>
          </div>
          <label className="check"><input type="checkbox" role="switch" className="switch" name="instant_book" defaultChecked={Boolean(l.instant_book)} /><span><strong>Instant book</strong><br /><span className="small muted">Renters with a confirmed email and a checked ID, or an earlier rental on Ajar, are accepted at once when the days are free. Everyone else still sends a request.</span></span></label>
          <label className="field"><span>Rent by</span><select name="rent_mode" defaultValue={String(l.rent_mode ?? 'daily')}><option value="daily">The day</option><option value="hourly">The hour</option><option value="both">The day or the hour</option></select></label>
          <div className="grid2">
            <label className="field"><span>Price per hour (CAD)</span><input type="number" name="price_hour" min="1" step="0.50" inputMode="decimal" defaultValue={typeof l.price_hour_cents === 'number' ? l.price_hour_cents / 100 : ''} /></label>
            <label className="field"><span>Hourly rentals come in blocks of</span><select name="slot_minutes" defaultValue={String(l.slot_minutes ?? 60)}><option value="30">30 minutes</option><option value="60">1 hour</option><option value="120">2 hours</option><option value="180">3 hours</option><option value="240">4 hours</option></select></label>
          </div>
          <div className="scroll" tabIndex={0} role="region" aria-label="Pickup and return hours"><table className="tbl hours"><caption className="small muted">Hours for pickups and returns (hourly rentals)</caption><thead><tr><th scope="col">Day</th><th scope="col">Open</th><th scope="col">Close</th></tr></thead><tbody>
            {['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d, i) => { const h = (l.open_hours as Record<string, [number, number]> | undefined)?.[String(i)]; const t = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; return (
              <tr key={d}><td><label className="check"><input type="checkbox" name={`day_${i}`} defaultChecked={Boolean(h)} /><span>{d}</span></label></td>
                <td data-label="Open"><input type="time" name={`open_${i}`} defaultValue={h ? t(h[0]) : '09:00'} step={1800} aria-label={`${d} opens`} /></td><td data-label="Close"><input type="time" name={`close_${i}`} defaultValue={h ? t(h[1]) : '18:00'} step={1800} aria-label={`${d} closes`} /></td></tr>); })}
          </tbody></table></div>
          <label className="field"><span>Days held after each return</span><select name="turnaround_days" defaultValue={String(l.turnaround_days ?? 0)}>{[0, 1, 2, 3, 4, 5, 6, 7].map((d) => <option key={d} value={d}>{d === 0 ? 'None: it can go out the same day' : d === 1 ? '1 day' : `${d} days`}</option>)}</select><small>For cleaning and checks. The calendar keeps these days free after every return.</small></label>
          <label className="field"><span>My rental terms (optional)</span><textarea name="terms" maxLength={4000} defaultValue={String(l.terms ?? '')} placeholder="How to use it, cleaning, what happens with damage." /><small>Shown on the listing with Ajar's own terms, which always apply. Ajar's commission on this listing is {(Number(l.commission_bps ?? 0) / 100).toFixed(Number(l.commission_bps ?? 0) % 100 ? 1 : 0)} percent of the rental.</small></label>
        </Form>
        <p className="small"><a href="/account/calendar">Block days or set closed days in my calendar</a></p>
      </fieldset>
      {l.car ? <div className={`note ${l.car.status === 'live' ? 'ok' : ''}`} role="status" data-testid="car-state"><p>{CAR_STATE[l.car.status]}</p>
        {l.car.can_undo && l.car.status === 'waiting' ? <Form action={agree} submit="Take it back" variant="ghost sm" className=""><input type="hidden" name="id" value={l.id} /><input type="hidden" name="do" value="undo" /></Form> : null}</div>
        : car || l.is_car ? <div className="note stack" role={car ? 'alert' : undefined} data-testid="car-note"><p>{canSend ? REVIEW_WORDS.car_send : REVIEW_WORDS.car}</p>
          {canSend ? <Form action={agree} submit="I agree, send my car" className="stack" testId="car-agree"><p className="small">{CAR_AGREE}</p><input type="hidden" name="id" value={l.id} /></Form> : null}
          <p><a className={`btn ${canSend ? 'btn--ghost ghost' : 'btn--primary'}`} href="https://carmacars.ca/list-your-car" rel="noopener">List my car on CarmaCars.ca</a></p></div> : null}
      <div className="publishbar">
        {missing.length ? <div className="note bad" role="alert" data-testid="missing"><strong>Still needed before it can go live:</strong><ul className="missing">{missing.map((m) => <li key={m}>{m}</li>)}</ul></div> : null}
        {msg?.text ? <p className={`note ${msg.ok ? 'ok' : 'bad'}`} role={msg.ok ? 'status' : 'alert'}>{msg.text}</p> : null}
        {toGo.length && !missing.length ? <p className="togo" data-testid="to-go"><b>Still to add:</b> {toGo.slice(0, 2).map((m) => m.replace(/ \(.*\)$/, '')).join(', ')}{toGo.length > 2 ? ` and ${toGo.length - 2} more` : ''}</p> : null}
        <div className="row">
          <button type="button" className="btn btn--primary amber" onClick={() => void publish()} disabled={busy || uploading > 0} title={busy ? 'One moment: this is still working.' : uploading > 0 ? 'Wait for the photos to finish uploading.' : undefined} data-testid="publish" data-guide="listing-publish">{busy ? 'Checking' : live ? 'Save and check again' : 'Publish'}</button>
          {live ? <Form action={pauseListing} submit="Pause listing" variant="ghost" className=""><input type="hidden" name="id" value={l.id} /><input type="hidden" name="do" value="pause" /></Form> : null}
          {l.status === 'paused' ? <Form action={pauseListing} submit="Make it live again" variant="ghost" className=""><input type="hidden" name="id" value={l.id} /><input type="hidden" name="do" value="resume" /></Form> : null}
          <span className="saved" aria-live="polite">{saved || (l.status === 'draft' ? 'Saves as you type' : '')}</span>
        </div>
      </div>
      {l.status !== 'draft' || v.title ? <Form action={duplicateListing} submit="Copy this listing" variant="ghost sm" className="copy" testId="duplicate"><input type="hidden" name="id" value={l.id} /></Form> : null}
      <Form action={pauseListing} submit="Remove listing" variant="danger sm" className="remove" confirm="Remove this listing for good?"><input type="hidden" name="id" value={l.id} /><input type="hidden" name="do" value="archive" /></Form>
    </div>
  );
}
