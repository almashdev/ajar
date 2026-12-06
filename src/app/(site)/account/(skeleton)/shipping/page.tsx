import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { money } from '@/lib/format';
import { requireAccount } from '@/server/account';
import { Form } from '@/features/forms/Form';
import { shipProfileSave } from '@/server/actions/shipping';

// Shipping profiles (YP-40): how a lister ships, priced flat, by weight or at a carrier's base plus per-kilo rate, with
// the days it takes. A listing uses one profile and its packed weight; renters see the fee on the rent form.
export const metadata = privateMeta('My shipping');
interface P { id: string; name: string; kind: 'flat' | 'weight' | 'carrier'; flat_cents: number | null; weight_table: Array<{ up_to_kg: number; cents: number }>; carrier: string | null; base_cents: number | null; per_kg_cents: number | null; lead_days: number; regions: string[]; both_ways: boolean; active: boolean; listings: number }
const says = (p: P, cur: string) => p.kind === 'flat' ? `${money(p.flat_cents ?? 0, cur)} a parcel` : p.kind === 'carrier' ? `${p.carrier ? `${p.carrier}: ` : ''}${money(p.base_cents ?? 0, cur)} plus ${money(p.per_kg_cents ?? 0, cur)} a kilo`
  : p.weight_table.map((r) => `up to ${r.up_to_kg} kg ${money(r.cents, cur)}`).join(', ');
function Fields({ p }: { p?: P }) {
  return (<>
    {p ? <input type="hidden" name="id" value={p.id} /> : null}
    <div className="row"><label className="field"><span>Name</span><input name="name" required minLength={2} maxLength={60} defaultValue={p?.name ?? ''} placeholder="Small parcel" /></label>
      <label className="field"><span>Priced</span><select name="kind" defaultValue={p?.kind ?? 'flat'}><option value="flat">One flat fee</option><option value="weight">By weight (table)</option><option value="carrier">Carrier rate (base plus per kilo)</option></select></label>
      <label className="field"><span>Days to arrive</span><input name="lead_days" type="number" inputMode="numeric" min={0} max={30} defaultValue={String(p?.lead_days ?? 2)} /></label></div>
    <div className="row"><label className="field"><span>Flat fee</span><input name="flat" inputMode="decimal" defaultValue={p?.flat_cents != null ? String(p.flat_cents / 100) : ''} placeholder="15" /></label>
      <label className="field"><span>Carrier name</span><input name="carrier" maxLength={60} defaultValue={p?.carrier ?? ''} placeholder="Your usual courier" /></label>
      <label className="field"><span>Carrier base fee</span><input name="base" inputMode="decimal" defaultValue={p?.base_cents != null ? String(p.base_cents / 100) : ''} placeholder="9" /></label>
      <label className="field"><span>Per kilo</span><input name="per_kg" inputMode="decimal" defaultValue={p?.per_kg_cents != null ? String(p.per_kg_cents / 100) : ''} placeholder="1.25" /></label></div>
    <fieldset><legend className="small">Weight table (fill for &ldquo;by weight&rdquo;; each row is &ldquo;up to this many kilos costs&rdquo;)</legend>
      {[1, 2, 3, 4, 5].map((i) => { const w = p?.weight_table[i - 1]; return <div className="row" key={i}><label className="field"><span>Up to kg</span><input name={`w${i}`} inputMode="decimal" defaultValue={w ? String(w.up_to_kg) : ''} /></label>
        <label className="field"><span>Fee</span><input name={`p${i}`} inputMode="decimal" defaultValue={w ? String(w.cents / 100) : ''} /></label></div>; })}</fieldset>
    <label className="field"><span>Ships to provinces</span><input name="regions" maxLength={60} defaultValue={p?.regions.join(', ') ?? ''} placeholder="ON, QC (blank: all of Canada)" /></label>
    <label className="check"><input type="checkbox" role="switch" className="switch" name="both_ways" defaultChecked={p?.both_ways ?? true} /> <span>The fee covers the return parcel too (you send a prepaid return label)</span></label>
  </>);
}
export default async function Shipping() {
  const a = await requireAccount('/account/shipping');
  const { rows: list, currency: cur } = await api<{ rows: P[]; currency: string }>('ship_profiles', { account_id: a.id });
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <p><Link href="/account">Back to my account</Link></p>
      <h1>My shipping</h1>
      <p>Ship items to renters who cannot pick up. Make a profile for each way you ship, then choose it on a listing with the packed weight. Renters see the fee and the days it takes before they send a request; the whole fee is yours.</p>
      <p className="small muted">Ship so it arrives by the first rental day. Requests that start sooner than a profile&rsquo;s days to arrive cannot choose shipping. Add the tracking number on the rental once it is on its way; we email it to the renter.</p>
      <h2>My profiles</h2>
      {list.length ? list.map((p) => <details key={p.id} className="card" data-testid="ship-profile"><summary><strong>{p.name}</strong>: {says(p, cur)}, {p.lead_days === 1 ? '1 day' : `${p.lead_days} days`}{p.regions.length ? `, to ${p.regions.join(', ')}` : ''} ({p.listings === 1 ? '1 listing' : `${p.listings} listings`})</summary>
        <Form action={shipProfileSave} submit="Save" className="stack"><Fields p={p} /></Form>
        <Form action={shipProfileSave} submit="Remove" variant="ghost sm" className="" confirm="Remove this profile? Listings using it stop offering shipping."><input type="hidden" name="id" value={p.id} /><input type="hidden" name="action" value="delete" /></Form></details>)
        : <p className="muted">No profiles yet. Your listings are pickup only, or delivery where you set it on the listing.</p>}
      <details className="card" open><summary>Add a profile</summary><Form action={shipProfileSave} submit="Save the profile" testId="ship-new" className="stack"><Fields /></Form></details>
    </div>
  );
}
