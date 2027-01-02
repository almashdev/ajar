'use client';
import { Fragment, useEffect, useRef, useState } from 'react';
import { Form } from '@/features/forms/Form';
import { priceFor, sendRequest, type Quote } from '@/server/actions/request';
import { dayRange, money } from '@/lib/format';
import { handoffQuote } from '@/server/actions/shipping';
import { promoCheck } from '@/server/actions/promo';
import { upsell } from '@almash/kit/upsell';
import { addDays, quickDays } from './quick';
import { onDays, sayDays } from '@/features/item/days';
import { UpsellNudge } from '@almash/kit/upsell/nudge';

// The rent form on a listing: days (and how many, when the lister has several) or, for an item that rents by the
// hour, a day, a start time and hours. The price is worked out by the server as the renter chooses and shown in
// full before they send: rental, service fee, tax, total and any deposit hold. Nothing is charged for asking.
/** A question Admin added to checkout (YP-38), asked before the request is sent. */
export interface Step { id: string; label: string; help: string | null; kind: 'text' | 'choice' | 'agree' | 'notes'; choices: string[]; required: boolean }
function StepField({ s }: { s: Step }) {
  const name = `step_${s.id}`;
  if (s.kind === 'agree') return <label className="check"><input type="checkbox" name={name} required={s.required} /> <span>{s.label}</span></label>;
  return (
    <label className="field"><span>{s.label}{s.required ? '' : ' (optional)'}</span>
      {s.kind === 'choice' ? <select name={name} required={s.required} defaultValue=""><option value="">Choose</option>{s.choices.map((c) => <option key={c} value={c}>{c}</option>)}</select>
        : s.kind === 'notes' ? <textarea name={name} required={s.required} maxLength={2000} /> : <input name={name} required={s.required} maxLength={300} />}
      {s.help ? <small>{s.help}</small> : null}</label>
  );
}
/** The ways the item can reach the renter (YP-40): pickup always; delivery within a radius and shipping when the lister set them. */
export interface Handoff { delivery: { km: number; base_cents: number; km_cents: number } | null; shipping: { name: string; lead_days: number; both_ways: boolean; regions: string[]; cents: number } | null }
function HandoffField({ slug, h, units, currency }: { slug: string; h: Handoff; units: string; currency: string }) {
  const [m, setM] = useState<'pickup' | 'delivery' | 'shipping'>('pickup');
  const [postal, setPostal] = useState('');
  const [fee, setFee] = useState<{ cents?: number; km?: number; message?: string } | null>(null);
  useEffect(() => {
    if (m === 'pickup' || postal.replace(/\s/g, '').length < 6) { const t = setTimeout(() => setFee(null), 0); return () => clearTimeout(t); }
    const t = setTimeout(async () => setFee(await handoffQuote(slug, m, postal, Number(units) || 1)), 250);
    return () => clearTimeout(t);
  }, [slug, m, postal, units]);
  return (
    <fieldset className="stack" data-testid="handoff"><legend>How do you want it?</legend>
      <label className="check"><input type="radio" name="handoff" value="pickup" checked={m === 'pickup'} onChange={() => setM('pickup')} /> <span>I will pick it up (free)</span></label>
      {h.delivery ? <label className="check"><input type="radio" name="handoff" value="delivery" checked={m === 'delivery'} onChange={() => setM('delivery')} /> <span>Deliver it to me (within {h.delivery.km} km, from {money(h.delivery.base_cents, currency)})</span></label> : null}
      {h.shipping ? <label className="check"><input type="radio" name="handoff" value="shipping" checked={m === 'shipping'} onChange={() => setM('shipping')} /> <span>Ship it to me ({h.shipping.lead_days === 1 ? '1 day' : `${h.shipping.lead_days} days`} to arrive{h.shipping.regions.length ? `, to ${h.shipping.regions.join(', ')}` : ''}{h.shipping.both_ways ? ', return label included' : ''})</span></label> : null}
      {m !== 'pickup' ? <div className="grid2">
        <label className="field"><span>Street address and city</span><input name="handoff_address" required minLength={6} maxLength={300} autoComplete="street-address" /></label>
        <label className="field"><span>Postal code</span><input name="handoff_postal" required maxLength={10} autoComplete="postal-code" value={postal} onChange={(e) => setPostal(e.target.value)} /></label>
      </div> : null}
      <div aria-live="polite">{fee?.message ? <p className="note bad">{fee.message}</p> : fee?.cents !== undefined ? <p className="small" data-testid="handoff-fee">{m === 'shipping' ? 'Shipping' : 'Delivery'}: {money(fee.cents, currency)}{fee.km !== undefined ? ` (${fee.km} km)` : ''}, added to the total when you send.</p> : null}</div>
    </fieldset>
  );
}
/** An extra the lister offers with the item (row 18): priced per rental and per hour, day, week or month. */
export interface Addon { id: string; name: string; note: string | null; rental_cents: number | null; hour_cents: number | null; day_cents: number | null; week_cents: number | null; month_cents: number | null; max_qty: number; required: boolean }
const addonPrice = (a: Addon, c: string) => [a.rental_cents !== null ? `${money(a.rental_cents, c)} a rental` : '', a.hour_cents !== null ? `${money(a.hour_cents, c)} an hour` : '', a.day_cents !== null ? `${money(a.day_cents, c)} a day` : '',
  a.week_cents !== null ? `${money(a.week_cents, c)} a week` : '', a.month_cents !== null ? `${money(a.month_cents, c)} a month` : ''].filter(Boolean).join(', ');
const hourOnly = (a: Addon) => a.hour_cents !== null && a.rental_cents === null && a.day_cents === null && a.week_cents === null && a.month_cents === null;
function AddonsField({ list, by, sel, setSel, currency }: { list: Addon[]; by: 'day' | 'hour'; sel: Record<string, number>; setSel: (f: (o: Record<string, number>) => Record<string, number>) => void; currency: string }) {
  const shown = list.filter((a) => by === 'hour' || !hourOnly(a));
  if (!shown.length) return null;
  return (
    <fieldset className="stack" data-testid="addons"><legend>Add-ons</legend>
      {shown.map((a) => a.max_qty > 1 ? (
        <label key={a.id} className="field"><span>{a.name} ({addonPrice(a, currency)}){a.required ? ', included' : ''}</span>
          <input type="number" inputMode="numeric" name={`addon_${a.id}`} min={a.required ? 1 : 0} max={a.max_qty} value={sel[a.id] ?? (a.required ? 1 : 0)} onChange={(e) => { const n = Math.max(0, Math.min(a.max_qty, Number(e.target.value) || 0)); setSel((o) => ({ ...o, [a.id]: n })); }} />
          {a.note ? <small>{a.note}</small> : null}</label>
      ) : (
        <label key={a.id} className="check"><input type="checkbox" name={`addon_${a.id}`} value="1" checked={a.required || (sel[a.id] ?? 0) > 0} disabled={a.required} onChange={(e) => setSel((o) => ({ ...o, [a.id]: e.target.checked ? 1 : 0 }))} />
          <span>{a.name} ({addonPrice(a, currency)}){a.required ? ', included with every rental' : ''}{a.note ? <><br /><span className="small muted">{a.note}</span></> : null}</span>
          {a.required ? <input type="hidden" name={`addon_${a.id}`} value="1" /> : null}</label>
      ))}
    </fieldset>
  );
}
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const clock = (m: number) => { const h = Math.floor(m / 60), mm = m % 60, am = h < 12; return `${((h + 11) % 12) + 1}${mm ? `:${String(mm).padStart(2, '0')}` : ''} ${am ? 'am' : 'pm'}`; };
export function RentForm({ slug, today, units, mode, slot, hours, instant, steps = [], handoff = null, currency = 'CAD', addons = [], tips = [10, 15, 20], promo = true, weekCents = null, minDays = 1, from = null, booked = [], closed = [], feePercent, nights = false, passOn = false }: { slug: string; today: string; units: number; mode: 'daily' | 'hourly' | 'both'; slot: number; hours: Record<string, [number, number]>; instant: boolean; steps?: Step[]; handoff?: Handoff | null; currency?: string; addons?: Addon[]; tips?: number[]; promo?: boolean; weekCents?: number | null; minDays?: number; from?: string | null; booked?: Array<{ from: string; to: string }>; closed?: Array<{ from: string; to: string }>; feePercent?: number; /** a small stay counts nights */ nights?: boolean; /** say that an unanswered request is passed on */ passOn?: boolean }) {
  const [how, setHow] = useState<'instant' | 'request'>('instant');
  const [by, setBy] = useState<'day' | 'hour'>(mode === 'hourly' ? 'hour' : 'day');
  const [v, setV] = useState({ start: '', end: '', units: '1', start_time: '', hours: '' });
  const [q, setQ] = useState<Quote | null>(null);
  const [sel, setSel] = useState<Record<string, number>>({});
  const [tip, setTip] = useState({ choice: 'none', amount: '' });
  const [code, setCode] = useState('');
  const [off, setOff] = useState<{ ok: boolean; cents?: number; label?: string; message?: string } | null>(null);
  // the days as they are now: two fields can change before the next render (a kept form that is filled again)
  const now = useRef({ start: '', end: '' });
  const seq = useRef(0), box = useRef<HTMLDivElement>(null);
  // days typed before the page was ready to listen (a slow phone, a browser that refills the form) are kept; a link can bring its days
  useEffect(() => {
    const el = (n: string) => box.current?.querySelector<HTMLInputElement>(`[name=${n}]`)?.value ?? '';
    const link = new URLSearchParams(window.location.search), from_ = link.get('start') ?? '', to_ = link.get('end') ?? '';
    const linked = mode !== 'hourly' && /^\d{4}-\d\d-\d\d$/.test(from_) && /^\d{4}-\d\d-\d\d$/.test(to_) && from_ >= today && to_ >= from_;
    const start = el('start') || (linked ? from_ : ''), end = el('end') || (linked ? to_ : ''); if (!start && !end) return;
    const t = setTimeout(() => { if (linked) sayDays({ start, end }); now.current = { start: now.current.start || start, end: now.current.end || end }; setV((o) => ({ ...o, start: o.start || start, end: o.end || end })); }, 0); return () => clearTimeout(t);
  }, [mode, today]);
  const set = (k: string, val: string) => setV((o) => ({ ...o, [k]: val }));
  // the calendar on the page and this form choose the same days
  const days = (start: string, end: string) => { now.current = { start, end }; setV((o) => ({ ...o, start, end })); sayDays({ start, end }); };
  useEffect(() => onDays((d) => { now.current = { start: d.start, end: d.end }; setBy((b) => (mode === 'hourly' ? b : 'day')); setV((o) => (o.start === d.start && o.end === d.end ? o : { ...o, start: d.start, end: d.end })); }), [mode]);
  const open = v.start ? hours[String(new Date(`${v.start}T12:00:00`).getDay())] : undefined;
  const starts = open ? Array.from({ length: Math.max(0, Math.floor((open[1] - open[0]) / slot)) }, (_, i) => open[0] + i * slot) : [];
  const startM = v.start_time ? Number(v.start_time.slice(0, 2)) * 60 + Number(v.start_time.slice(3)) : null;
  const lengths = open && startM !== null ? Array.from({ length: Math.floor((open[1] - startM) / slot) }, (_, i) => ((i + 1) * slot) / 60) : [];
  useEffect(() => {
    const ready = by === 'day' ? v.start && v.end && v.end >= v.start : v.start && v.start_time && v.hours;
    const n = ++seq.current;
    if (!ready) { const t = setTimeout(() => setQ(null), 0); return () => clearTimeout(t); }
    const t = setTimeout(async () => { const r = await priceFor({ slug, start: v.start, end: by === 'day' ? v.end : v.start, units: v.units, hours: by === 'hour' ? v.hours : '', addons: sel, tip_percent: /^\d+$/.test(tip.choice) ? tip.choice : '', tip: tip.choice === 'custom' ? tip.amount : '' }); if (n === seq.current) setQ(r); }, 200);
    return () => clearTimeout(t);
  }, [slug, by, v.start, v.end, v.units, v.start_time, v.hours, sel, tip]);
  useEffect(() => {
    const ready = code.trim().length >= 4 && v.start && (by === 'day' ? v.end : v.hours);
    const t = setTimeout(async () => setOff(ready ? await promoCheck({ slug, start: v.start, end: by === 'day' ? v.end : v.start, units: v.units, hours: by === 'hour' ? v.hours : '', code, addons: sel }) : null), 300);
    return () => clearTimeout(t);
  }, [slug, by, code, v.start, v.end, v.units, v.hours, sel]);
  return (
    <Form action={sendRequest} submit={instant && how === 'instant' ? 'Book instantly' : instant ? 'Request to book' : 'Send rent request'} busyText="Sending" testId="request-form" signal="form_started" keep={`rent-${slug}`} capture="rent_request" started about={`/listing/${slug}`}>
      <input type="hidden" name="slug" value={slug} />
      {/* r50 (3900): the renter chooses; Book instantly still needs a confirmed email, and a checked ID or an earlier rental (else it goes as a request) */}
      {instant ? <fieldset className="field" data-testid="book-choice"><legend>How do you want to book?</legend>
        <label className="check"><input type="radio" name="how" value="instant" checked={how === 'instant'} onChange={() => setHow('instant')} /> <span><strong>Book instantly</strong>: accepted at once, then you pay to confirm</span></label>
        <label className="check"><input type="radio" name="how" value="request" checked={how === 'request'} onChange={() => setHow('request')} /> <span><strong>Request to book</strong>: the lister answers first, nothing is charged</span></label>
      </fieldset> : null}
      {mode === 'both' ? <div className="views" role="group" aria-label="Rent by"><button type="button" aria-pressed={by === 'day'} onClick={() => setBy('day')}>By the day</button><button type="button" aria-pressed={by === 'hour'} onClick={() => setBy('hour')}>By the hour</button></div> : null}
      {by === 'day' ? (
        <><div className="quick" role="group" aria-label="Quick choice of days">{quickDays({ today, minDays, from, booked, closed }).map((d) => <button key={d.label} type="button" aria-pressed={v.start === d.start && v.end === d.end} onClick={() => days(d.start, d.end)}>{d.label}</button>)}</div>
        <div className="grid2" ref={box}>
          <label className="field"><span>{nights ? 'First night' : 'First day'}</span><input type="date" name="start" min={from && from > today ? from : today} required value={v.start} onChange={(e) => { const s = e.target.value, last = now.current.end; days(s, s && (!last || last < s) ? addDays(s, minDays - 1) : last); }} /></label>
          <label className="field"><span>{nights ? 'Last night' : 'Last day'}</span><input type="date" name="end" min={v.start || today} required value={v.end} onChange={(e) => days(now.current.start, e.target.value)} /></label>
        </div></>
      ) : (
        <>
          <label className="field"><span>Day</span><input type="date" name="start" min={today} required value={v.start} onChange={(e) => setV((o) => ({ ...o, start: e.target.value, start_time: '', hours: '' }))} /></label>
          {v.start && !open ? <p className="note">This item is not rented on that day. Choose another day.</p> : null}
          <div className="grid2">
            <label className="field"><span>Start time</span><select name="start_time" required value={v.start_time} onChange={(e) => setV((o) => ({ ...o, start_time: e.target.value, hours: '' }))} disabled={!starts.length}><option value="">Choose</option>{starts.map((m) => <option key={m} value={hhmm(m)}>{clock(m)}</option>)}</select></label>
            <label className="field"><span>Hours</span><select name="hours" required value={v.hours} onChange={(e) => set('hours', e.target.value)} disabled={!lengths.length}><option value="">Choose</option>{lengths.map((h) => <option key={h} value={String(h)}>{h}</option>)}</select></label>
          </div>
        </>
      )}
      {units > 1 ? <label className="field"><span>How many (of {units})</span><input type="number" inputMode="numeric" name="units" min={1} max={units} value={v.units} onChange={(e) => set('units', e.target.value)} required /></label> : null}
      <div aria-live="polite" data-testid="quote">
        {!q ? <p className="small muted">Choose your days to see the full price{feePercent ? `, with the ${feePercent}% service fee and any deposit hold` : ''}, before you send anything.</p> : null}
        {q && 'error' in q ? <p className="note bad">{q.error}</p> : null}
        {q && !('error' in q) ? (
          <dl className="kv quote">
            <dt>Rental{q.billable_days ? ` (${q.billable_days} ${nights ? (q.billable_days === 1 ? 'night' : 'nights') : q.billable_days === 1 ? 'day' : 'days'}${q.units > 1 ? `, ${q.units} items` : ''})` : q.hours ? ` (${q.hours} ${Number(q.hours) === 1 ? 'hour' : 'hours'})` : ''}</dt><dd>{money(q.rental_cents ?? q.subtotal_cents, q.currency)}</dd>
            {q.addons?.map((x) => <Fragment key={x.id}><dt>{x.name}{x.qty > 1 ? ` x ${x.qty}` : ''}</dt><dd>{money(x.cents, q.currency)}</dd></Fragment>)}
            <dt>Service fee</dt><dd>{money(q.renter_fee_cents, q.currency)}</dd>
            {q.tax_cents ? <><dt>Tax</dt><dd>{money(q.tax_cents, q.currency)}</dd></> : null}
            {q.tip_cents ? <><dt>Tip for the lister</dt><dd>{money(q.tip_cents, q.currency)}</dd></> : null}
            {off?.ok && off.cents ? <><dt>{off.label}</dt><dd>-{money(off.cents, q.currency)}</dd></> : null}
            <dt><strong>Total</strong></dt><dd><strong>{money(q.total_cents - (off?.ok ? off.cents ?? 0 : 0), q.currency)}</strong></dd>
            {q.deposit_cents ? <><dt>Deposit hold (returned)</dt><dd>{money(q.deposit_cents, q.currency)}</dd></> : null}
          </dl>
        ) : null}
        {q && !('error' in q) && q.currency === 'CAD' && by === 'day' && q.units === 1 && !q.price_adjust_percent && q.rental_cents && q.billable_days ? (
          <UpsellNudge className="note" u={upsell({ units: q.billable_days, totalCents: q.rental_cents, steps: weekCents ? [{ at: 7, priceCents: weekCents, name: 'weekly price', maxAdd: 3 }] : [] })} onAdd={(n) => days(v.start, addDays(v.end, n))} buttonClassName="btn ghost sm" />
        ) : null}
        {q && !('error' in q) && q.price_adjust_percent ? <p className="small muted" data-testid="price-adjust">Includes {q.price_adjust_percent > 0 ? 'busy-day pricing' : 'a discount'} for these days ({q.price_adjust_percent > 0 ? '+' : ''}{q.price_adjust_percent}%).</p> : null}
        {q && !('error' in q) && q.closed.length && q.billable_days !== null && q.billable_days < q.days ? <p className="small muted">Closed days in between are not charged.</p> : null}
        {q && !('error' in q) && q.free_units < Number(v.units || 1) ? <p className="note bad">{units > 1 ? `Only ${q.free_units} available on those days.` : 'Those days are already booked.'}</p> : null}
        {q && !('error' in q) && by === 'day' && q.near?.length ? <div className="stack" data-testid="near-days"><p className="small"><strong>The nearest available days</strong></p>
          <div className="quick" role="group" aria-label="The nearest available days">{q.near.map((n) => <button key={n.start} type="button" onClick={() => days(n.start, n.end)}>{dayRange(n.start, n.end)}</button>)}</div></div> : null}
        {q && !('error' in q) && q.like?.length ? <div className="stack" data-testid="like-items"><p className="small"><strong>Available on your days</strong></p>
          <ul className="small">{q.like.map((x) => <li key={x.slug}><a href={`/listing/${x.slug}?start=${v.start}&end=${v.end}`}>{x.title}</a>, {money(x.price_day_cents, x.currency)} a {nights ? 'night' : 'day'}</li>)}</ul></div> : null}
      </div>
      {addons.length ? <AddonsField list={addons} by={by} sel={sel} setSel={setSel} currency={q && !('error' in q) ? q.currency : currency} /> : null}
      {handoff && (handoff.delivery || handoff.shipping) ? <HandoffField slug={slug} h={handoff} units={v.units} currency={q && !('error' in q) ? q.currency : currency} /> : null}
      {tips.length ? <fieldset className="stack" data-testid="tip"><legend>Tip for the lister (optional)</legend>
        <div className="row" role="radiogroup" aria-label="Tip">
          {['none', ...tips.map(String), 'custom'].map((c) => <label key={c} className="check"><input type="radio" name="tip_choice" value={c} checked={tip.choice === c} onChange={() => setTip((o) => ({ ...o, choice: c }))} /> <span>{c === 'none' ? 'No tip' : c === 'custom' ? 'Other amount' : `${c}%`}</span></label>)}
        </div>
        {tip.choice === 'custom' ? <label className="field"><span>Tip amount</span><input name="tip_amount" inputMode="decimal" value={tip.amount} onChange={(e) => setTip((o) => ({ ...o, amount: e.target.value }))} placeholder="10" /></label> : null}
        <small>All of it goes to the lister, with no fee taken. You can also tip after the rental.</small>
      </fieldset> : null}
      {promo ? <label className="field"><span>Promo code (optional)</span><input name="promo" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={24} autoComplete="off" data-testid="promo" />
        <span aria-live="polite">{off && !off.ok ? <small className="bad">{off.message}</small> : off?.ok ? <small>{off.label}: you save {money(off.cents ?? 0, currency)}.</small> : null}</span></label> : null}
      {steps.length ? <div className="stack" data-testid="checkout-steps">{steps.map((st) => <StepField key={st.id} s={st} />)}</div> : null}
      <label className="field"><span>Message to the lister</span><textarea name="message" maxLength={2000} placeholder="What do you need it for?" /><small>Phone numbers and emails are hidden. {instant && how === 'instant' ? 'Book instantly accepts your rental at once when your ID is checked or you have rented on Ajar before; otherwise it goes to the lister as a request.' : 'Nothing is charged for sending a request.'}</small></label>
      {passOn && !(instant && how === 'instant') ? <p className="small muted" data-testid="pass-on">If nobody answers within the hour (we skip the night), we ask the next nearest similar item and tell you. The first yes wins. We ask you before a dearer one, and you can stop it on your leads page.</p> : null}
    </Form>
  );
}
