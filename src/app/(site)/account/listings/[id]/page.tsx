import Link from 'next/link';
import { notFound } from 'next/navigation';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { requireAccount } from '@/server/account';
import { boot, setting } from '@/server/site';
import { ListingEditor } from '@/features/listing/ListingEditor';
import { removeFile, saveAttributes, type Mine } from '@/server/actions/listing';
import { Form } from '@/features/forms/Form';
import { FileUpload } from '@/features/listing/FileUpload';
import { listerCurrency, listingPayOptions } from '@/server/actions/money';
import { listingSale } from '@/server/actions/sale';
import { listingHandoffSave } from '@/server/actions/shipping';

type Attr = { id: string; key: string; label: string; kind: 'text' | 'number' | 'choice' | 'yes_no'; choices: string[]; required: boolean; value: string | null };
type LFile = { id: string; key: string; label: string; type: string; bytes: number };

// The single-page listing form (YP-03): basics, photos, price, availability, rules, pickup area.
export const metadata = privateMeta('My listing');
export const dynamic = 'force-dynamic';
export default async function EditListing({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const a = await requireAccount(`/account/listings/${id}`);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [l, b, profiles] = await Promise.all([api<Mine | null>('listing_mine', { account_id: a.id, id }), boot(), api<{ rows: Array<{ id: string; name: string; active: boolean }> }>('ship_profiles', { account_id: a.id }).then((x) => x.rows)]);
  if (!l) notFound();
  const attrs = (l.attributes ?? []) as Attr[], files = (l.files ?? []) as LFile[];
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <p><Link href="/account">Back to my account</Link></p>
      <h1>{l.status === 'draft' ? 'List an item' : 'My listing'}</h1>
      <ListingEditor initial={l} categories={b.categories.map((c) => [c.id, c.name])} places={b.places.map((p) => [p.id, p.name])} maxPhotos={setting(b, 'listing_max_photos', 12)} verified={a.verified} />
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
      {l.id && setting(b, 'pay_at_pickup_on', true) ? (
        <section className="card stack" style={{ marginTop: 16 }} aria-labelledby="pay-h" data-testid="pay-options">
          <h2 id="pay-h" style={{ marginTop: 0 }}>How renters pay</h2>
          <p className="small muted">Renters always can pay online by card. You can also let them pay you in cash at pickup: they save a card for the deposit, you tap "Cash received", and Ajar's share comes out of your next withdrawal.</p>
          <Form action={listingPayOptions} submit="Save" className="stack"><input type="hidden" name="id" value={l.id} />
            <label className="check"><input type="checkbox" name="pay_at_pickup" defaultChecked={!!l.pay_at_pickup} /> <span>Renters may pay me in cash at pickup</span></label></Form>
        </section>
      ) : null}
      {l.id && l.handoff_on ? (
        <section className="card stack" style={{ marginTop: 16 }} aria-labelledby="handoff-h" data-testid="handoff-options">
          <h2 id="handoff-h" style={{ marginTop: 0 }}>Delivery and shipping</h2>
          <p className="small muted">Pickup is always on. Add delivery within a distance of your pickup point, a shipping profile, or both; the renter chooses on the rent form and the fee is yours in full. Shipping profiles live on <Link href="/account/shipping">My shipping</Link>.</p>
          <Form action={listingHandoffSave} submit="Save" className="stack"><input type="hidden" name="id" value={l.id} />
            <label className="check"><input type="checkbox" name="delivers" defaultChecked={l.delivery_km != null} disabled={!l.has_pickup_point} /> <span>I deliver</span></label>
            {l.has_pickup_point ? null : <p className="small muted">Add the pickup address above first; delivery distances are measured from it.</p>}
            <div className="row">
              <label className="field"><span>Within (km)</span><input name="delivery_km" type="number" min={1} max={setting(b, 'delivery_max_km', 100)} defaultValue={l.delivery_km != null ? String(l.delivery_km) : '15'} /></label>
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
              <label className="field"><span>How many to sell</span><input name="sale_qty" type="number" min={0} max={10000} defaultValue={String(l.sale_qty ?? 1)} /></label>
            </div>
            <label className="check"><input type="checkbox" name="clearance" defaultChecked={!!l.clearance} /> <span>Clearance: show the old price, final sale</span></label>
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
