import { stop } from '@almash/kit/time';
import { progressWords, type Track } from '@almash/kit/steps';
import { ListerSteps } from '@/features/steps/ListerSteps';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { requireAccount } from '@/server/account';
import { carChannelOn } from '@/server/cars';
import { boot, setting } from '@/server/site';
import { ListingEditor } from '@/features/listing/ListingEditor';
import { removeFile, saveAttributes, type Mine } from '@/server/actions/listing';
import { Form } from '@/features/forms/Form';
import { FileUpload } from '@/features/listing/FileUpload';
import { listerCurrency, listingPayOptions } from '@/server/actions/money';
import { listingSale } from '@/server/actions/sale';
import { listingHandoffSave } from '@/server/actions/shipping';
import { addonSave } from '@/server/actions/addons';
import { icalImportSave, icalLink } from '@/server/actions/ical';
import { when } from '@/lib/format';
import { answerQuestion } from '@/server/actions/questions';

type Attr = { id: string; key: string; label: string; kind: 'text' | 'number' | 'choice' | 'yes_no'; choices: string[]; required: boolean; value: string | null };
type AddonRow = { id: string; name: string; note: string | null; rental_cents: number | null; hour_cents: number | null; day_cents: number | null; week_cents: number | null; month_cents: number | null; max_qty: number; required: boolean; active: boolean };
type Cal = { on: boolean; linked: boolean; link_read_at: string | null; max: number; rows: Array<{ id: string; name: string; host: string; active: boolean; ok_at: string | null; fetched_at: string | null; error: string | null; events: number }> };
type LFile = { id: string; key: string; label: string; type: string; bytes: number };

// The single-page listing form (YP-03): basics, photos, price, availability, rules, pickup area.
export const metadata = privateMeta('My listing');
export const dynamic = 'force-dynamic';
export default async function EditListing({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ photos?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const a = await requireAccount(`/account/listings/${id}`);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const steps = await api<Track | null>('lister_steps', { account_id: a.id, id }).catch(() => null);
  const [l, b, profiles, addons, cal] = await Promise.all([api<Mine | null>('listing_mine', { account_id: a.id, id }), boot(), api<{ rows: Array<{ id: string; name: string; active: boolean }> }>('ship_profiles', { account_id: a.id }).then((x) => x.rows),
    api<{ on: boolean; max: number; currency: string; rows: AddonRow[] }>('listing_addons', { account_id: a.id, id }).catch(() => null),
    api<Cal>('ical_imports', { account_id: a.id, id }).catch(() => null)]);
  if (!l) notFound();
  const attrs = (l.attributes ?? []) as Attr[], files = (l.files ?? []) as LFile[];
  return (
    <div className="wrap narrow acct-page">
      <h1>{l.status === 'draft' ? 'List an item' : 'My listing'}</h1>
      {sp.photos === 'missing' ? <p className="note">This is a copy. Some photos could not be copied: add them again below.</p> : null}
      {steps && steps.stage ? <details className="card golive"><summary><span>Your steps to go live<small>{progressWords(steps)}</small></span></summary><ListerSteps t={steps} viewer="owner" /></details> : null}
      <ListingEditor initial={l} categories={b.categories.map((c) => [c.id, c.name])} places={b.places.map((p) => [p.id, p.name])} maxPhotos={setting(b, 'listing_max_photos', 12)} verified={a.verified} canSend={carChannelOn()} />
      {l.questions?.length ? (
        <section id="questions" className="card stack" style={{ marginTop: 16 }} aria-labelledby="qs-h" data-testid="listing-questions">
          <h2 id="qs-h" style={{ marginTop: 0 }}>Questions from renters</h2>
          <p className="small muted">Your answer stands on the listing for everyone, without the name of who asked.</p>
          {l.questions.map((q) => <div key={q.id} className="qa-own"><p className="qa-q">{q.body}</p>
            <Form action={answerQuestion} submit={q.answer ? 'Save the answer' : 'Answer'} variant={q.answer ? 'ghost' : ''} className="stack"><input type="hidden" name="question_id" value={q.id} />
              <label className="field"><span>Your answer</span><textarea name="answer" required maxLength={1000} rows={2} defaultValue={q.answer ?? ''} /></label></Form>
            <Form action={answerQuestion} submit="Take it away" variant="ghost sm" className="" confirm="Take this question off your listing?"><input type="hidden" name="question_id" value={q.id} /><input type="hidden" name="action" value="hide" /></Form></div>)}
        </section>
      ) : null}
      {attrs.length ? (
        <section className="card stack" style={{ marginTop: 16 }} aria-labelledby="attr-h" data-testid="attr-form">
          <h2 id="attr-h" style={{ marginTop: 0 }}>Details for this category</h2>
          <p className="small muted">Renters filter by these. Required ones are needed before the listing goes live.</p>
          <Form action={saveAttributes} submit="Save the details"><input type="hidden" name="id" value={l.id} />
            {attrs.map((x) => <label key={x.id} className="field"><span>{x.label}{x.required ? '' : ' (optional)'}</span>
              {x.kind === 'choice' ? <select name={`attr_${x.key}`} defaultValue={x.value ?? ''} required={x.required}><option value="">Choose</option>{x.choices.map((c) => <option key={c} value={c}>{c}</option>)}</select>
                : x.kind === 'yes_no' ? <select name={`attr_${x.key}`} defaultValue={x.value ?? ''} required={x.required}><option value="">Choose</option><option value="yes">Yes</option><option value="no">No</option></select>
                : <input type={x.kind === 'number' ? 'number' : 'text'} step="any" name={`attr_${x.key}`} defaultValue={x.value ?? ''} maxLength={120} required={x.required} />}</label>)}
          </Form>
        </section>
      ) : null}
      {l.id ? (
        <section className="card stack" style={{ marginTop: 16 }} aria-labelledby="files-h">
          <h2 id="files-h" style={{ marginTop: 0 }}>Files for renters</h2>
          <p className="small muted">A manual, a set-up guide or a size chart. Renters download them from the listing page. Keep phone numbers and emails out of them.</p>
          {files.length ? <ul className="files">{files.map((f) => <li key={f.id} className="row"><a href={`/media/${f.key}`}>{f.label}</a><Form action={removeFile} submit="Remove" variant="ghost sm" className="" confirm="Remove this file?"><input type="hidden" name="id" value={f.id} /><input type="hidden" name="listing_id" value={l.id} /></Form></li>)}</ul> : null}
          <FileUpload listingId={l.id} max={setting(b, 'listing_max_files', 5)} count={files.length} />
        </section>
      ) : null}
      {l.id && addons?.on ? (
        <section className="card stack" style={{ marginTop: 16 }} aria-labelledby="addons-h" data-testid="addon-options">
          <h2 id="addons-h" style={{ marginTop: 0 }}>Add-ons</h2>
          <p className="small muted">Extras renters can add on the rent form: a helmet, a carry bag, set-up. Give each a price per rental, per hour, day, week or month (or several). They join the rental price, so the service fee and Ajar&rsquo;s commission apply as on the item. Up to {addons.max}.</p>
          {addons.rows.map((x) => <AddonForm key={x.id} listingId={l.id} cur={addons.currency} x={x} />)}
          {addons.rows.length < addons.max ? <AddonForm listingId={l.id} cur={addons.currency} x={null} /> : null}
        </section>
      ) : null}
      {l.id && cal?.on ? (
        <section className="card stack" style={{ marginTop: 16 }} aria-labelledby="cal-h" data-testid="calendar-sync">
          <h2 id="cal-h" style={{ marginTop: 0 }}>Calendar sync</h2>
          <p className="small muted">Share this listing&rsquo;s busy days with your own calendar or another rental site, and read their calendars here so an item booked elsewhere cannot be booked twice. We read other calendars every hour.</p>
          <Form action={icalLink} submit={cal.linked ? 'Make a new link' : 'Make my calendar link'} variant="ghost sm" className="" confirm={cal.linked ? 'Make a new link? The old one stops working.' : undefined}><input type="hidden" name="id" value={l.id} /></Form>
          {cal.linked ? <p className="small muted">You have a link{cal.link_read_at ? `, last read ${stop(when(cal.link_read_at))}` : ', not read yet.'} Lost it? Make a new one.</p> : null}
          {cal.rows.length ? <ul className="files">{cal.rows.map((x) => <li key={x.id} className="row"><span>{x.name} ({x.host}): {x.error ? <span className="bad">{x.error}</span> : x.ok_at ? `${x.events} busy ${x.events === 1 ? 'period' : 'periods'}, read ${when(x.ok_at)}` : 'waiting for the first read'}</span>
            <Form action={icalImportSave} submit="Remove" variant="ghost sm" className="" confirm="Stop reading this calendar?"><input type="hidden" name="id" value={l.id} /><input type="hidden" name="import_id" value={x.id} /><input type="hidden" name="action" value="delete" /></Form></li>)}</ul> : null}
          {cal.rows.length < cal.max ? <Form action={icalImportSave} submit="Add calendar" className="stack"><input type="hidden" name="id" value={l.id} />
            <div className="grid2"><label className="field"><span>Calendar link (.ics)</span><input name="url" type="url" required maxLength={600} placeholder="https://" /></label>
              <label className="field"><span>Name (optional)</span><input name="name" maxLength={60} placeholder="My other rental site" /></label></div></Form> : null}
        </section>
      ) : null}
      {l.id && setting(b, 'pay_at_pickup_on', true) ? (
        <section className="card stack" style={{ marginTop: 16 }} aria-labelledby="pay-h" data-testid="pay-options">
          <h2 id="pay-h" style={{ marginTop: 0 }}>How renters pay</h2>
          <p className="small muted">Renters always can pay online by card. You can also let them pay you in cash at pickup: they save a card for the deposit, you tap "Cash received", and Ajar's share comes out of your next withdrawal.</p>
          <Form action={listingPayOptions} submit="Save" className="stack"><input type="hidden" name="id" value={l.id} />
            <label className="check"><input type="checkbox" role="switch" className="switch" name="pay_at_pickup" defaultChecked={!!l.pay_at_pickup} /> <span>Renters may pay me in cash at pickup</span></label></Form>
        </section>
      ) : null}
      {l.id && l.handoff_on ? (
        <section className="card stack" style={{ marginTop: 16 }} aria-labelledby="handoff-h" data-testid="handoff-options">
          <h2 id="handoff-h" style={{ marginTop: 0 }}>Delivery and shipping</h2>
          <p className="small muted">Pickup is always on. Add delivery within a distance of your pickup point, a shipping profile, or both; the renter chooses on the rent form and the fee is yours in full. Shipping profiles live on <Link href="/account/shipping">My shipping</Link>.</p>
          <Form action={listingHandoffSave} submit="Save" className="stack"><input type="hidden" name="id" value={l.id} />
            <label className="check"><input type="checkbox" role="switch" className="switch" name="delivers" defaultChecked={l.delivery_km != null} disabled={!l.has_pickup_point} /> <span>I deliver</span></label>
            {l.has_pickup_point ? null : <p className="small muted">Add the pickup address above first; delivery distances are measured from it.</p>}
            <div className="row">
              <label className="field"><span>Within (km)</span><input name="delivery_km" type="number" inputMode="numeric" min={1} max={setting(b, 'delivery_max_km', 100)} defaultValue={l.delivery_km != null ? String(l.delivery_km) : '15'} /></label>
              <label className="field"><span>Base fee ({l.currency})</span><input name="delivery_base" inputMode="decimal" defaultValue={l.delivery_base_cents != null ? String(Number(l.delivery_base_cents) / 100) : '10'} /></label>
              <label className="field"><span>Per km ({l.currency})</span><input name="delivery_per_km" inputMode="decimal" defaultValue={l.delivery_km_cents != null ? String(Number(l.delivery_km_cents) / 100) : '1'} /></label>
            </div>
            <div className="row">
              <label className="field"><span>Shipping profile</span><select name="ship_profile_id" defaultValue={String(l.ship_profile_id ?? '')}><option value="">No shipping</option>{profiles.filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
              <label className="field"><span>Packed weight (kg)</span><input name="weight_kg" inputMode="decimal" defaultValue={l.weight_kg != null ? String(Number(l.weight_kg)) : ''} placeholder="4.5" /></label>
            </div>
          </Form>
        </section>
      ) : null}
      {l.id && l.sale_on ? (
        <section className="card stack" style={{ marginTop: 16 }} aria-labelledby="sale-h" data-testid="sale-options">
          <h2 id="sale-h" style={{ marginTop: 0 }}>Sell this item</h2>
          <p className="small muted">Rent it, sell it, or both. A buyer pays on Ajar, you hand it over or ship it, and the money joins your balance once the {setting(b, 'sale_return_days', 14)}-day return window closes. Ajar&rsquo;s commission for the category applies to the sale price. Clearance items show the old price and are final sale.</p>
          <Form action={listingSale} submit="Save" className="stack"><input type="hidden" name="id" value={l.id} />
            <label className="field"><span>This item is</span><select name="sale_mode" defaultValue={String(l.sale_mode ?? 'rent')}><option value="rent">For rent only</option><option value="both">For rent and for sale</option><option value="sell">For sale only</option></select></label>
            <div className="row">
              <label className="field"><span>Sale price ({l.currency})</span><input name="sale_price" inputMode="decimal" defaultValue={l.sale_price_cents ? String(Number(l.sale_price_cents) / 100) : ''} placeholder="250" /></label>
              <label className="field"><span>How many to sell</span><input name="sale_qty" type="number" inputMode="numeric" min={0} max={10000} defaultValue={String(l.sale_qty ?? 1)} /></label>
            </div>
            <label className="check"><input type="checkbox" role="switch" className="switch" name="clearance" defaultChecked={!!l.clearance} /> <span>Clearance: show the old price, final sale</span></label>
            <label className="field"><span>Old price for clearance ({l.currency}, optional)</span><input name="sale_was" inputMode="decimal" defaultValue={l.sale_was_cents ? String(Number(l.sale_was_cents) / 100) : ''} placeholder="400" /></label>
          </Form>
          <p className="small"><Link href="/account/orders">See my orders and sales</Link></p>
        </section>
      ) : null}
      {l.id && (l.currencies?.length ?? 0) > 1 ? (
        <section className="card stack" style={{ marginTop: 16 }} aria-labelledby="cur-h" data-testid="currency">
          <h2 id="cur-h" style={{ marginTop: 0 }}>Your currency</h2>
          <p className="small muted">Your prices are in {l.currency}. Renters pay in it and your payouts are in it; they can see a rough price in their own currency too. The choice is for all your listings and can change once no rental is open or waiting for its payout.</p>
          <Form action={listerCurrency} submit="Save" className="row">
            <label className="field"><span>Currency</span><select name="currency" defaultValue={l.currency}>{l.currencies?.map((c) => <option key={c} value={c}>{c}</option>)}</select></label></Form>
        </section>
      ) : null}
    </div>
  );
}
const amt = (c: number | null | undefined) => (typeof c === 'number' ? String(c / 100) : '');
function AddonForm({ listingId, cur, x }: { listingId: string; cur: string; x: AddonRow | null }) {
  return (
    <details className="card" open={!x} data-testid={x ? 'addon-row' : 'addon-new'}>
      <summary>{x ? `${x.name}${x.active ? '' : ' (hidden)'}${x.required ? ' (included)' : ''}` : 'Add an add-on'}</summary>
      <Form action={addonSave} submit={x ? 'Save add-on' : 'Add it'} className="stack"><input type="hidden" name="id" value={listingId} />{x ? <input type="hidden" name="addon_id" value={x.id} /> : null}
        <div className="grid2">
          <label className="field"><span>Name</span><input name="name" required minLength={2} maxLength={60} defaultValue={x?.name ?? ''} placeholder="Helmet" /></label>
          <label className="field"><span>Most a renter can add</span><input name="max_qty" type="number" inputMode="numeric" min={1} max={50} defaultValue={String(x?.max_qty ?? 1)} /></label>
        </div>
        <label className="field"><span>Note for renters (optional)</span><input name="note" maxLength={200} defaultValue={x?.note ?? ''} /></label>
        <div className="row">
          <label className="field"><span>Per rental ({cur})</span><input name="rental" inputMode="decimal" defaultValue={amt(x?.rental_cents)} /></label>
          <label className="field"><span>Per hour</span><input name="hour" inputMode="decimal" defaultValue={amt(x?.hour_cents)} /></label>
          <label className="field"><span>Per day</span><input name="day" inputMode="decimal" defaultValue={amt(x?.day_cents)} /></label>
          <label className="field"><span>Per week</span><input name="week" inputMode="decimal" defaultValue={amt(x?.week_cents)} /></label>
          <label className="field"><span>Per month</span><input name="month" inputMode="decimal" defaultValue={amt(x?.month_cents)} /></label>
        </div>
        <label className="check"><input type="checkbox" role="switch" className="switch" name="required" defaultChecked={!!x?.required} /> <span>Included with every rental</span></label>
        {x ? <label className="check"><input type="hidden" name="active" value="off" /><input type="checkbox" role="switch" className="switch" name="active" value="on" defaultChecked={x.active} /> <span>Show it on the rent form</span></label> : null}
      </Form>
      {x ? <Form action={addonSave} submit="Remove add-on" variant="ghost sm" className="" confirm="Remove this add-on?"><input type="hidden" name="id" value={listingId} /><input type="hidden" name="addon_id" value={x.id} /><input type="hidden" name="action" value="delete" /></Form> : null}
    </details>
  );
}
