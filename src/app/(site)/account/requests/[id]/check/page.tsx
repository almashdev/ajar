import { stop } from '@almash/kit/time';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { privateMeta } from '@/features/account/AuthShell';
import { api, said } from '@/lib/db/repo';
import { media } from '@/server/site';
import { requireAccount } from '@/server/account';
import { Notice } from '@/features/site/parts';
import { CheckPhotos, PhotoForm } from '@/features/uploads/parts';
import { Form } from '@/features/forms/Form';
import { handoverFromLast } from '@/server/actions/trust';
import { when } from '@/lib/format';
import { GoodToGo } from '@almash/kit/ready';
import type { Ready } from '@/features/rentals/deposit';
import { CheckSerial } from '@/features/handover/Serial';
import { serialWords } from '@/features/handover/serial-words';
import { Results, STAGE, type Check, type LastReturn } from '@/features/handover/Results';

// The pickup or return check (Handover, Condition reports, YP-20): the listing's checklist, each item fine or not,
// photos where the checklist asks for them. Both sides may do their own; the lister's check moves the rental on.
export const metadata = privateMeta('Pickup and return check');
interface H { mine: Check; last: LastReturn | null; other: Check | null; pickup: Check | null; number: string; status: string; title: string }
type P = { params: Promise<{ id: string }>; searchParams: Promise<{ stage?: string; unit?: string }> };
export default async function CheckPage({ params, searchParams }: P) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const a = await requireAccount(`/account/requests/${id}/check`);
  const stage = sp.stage === 'return' ? 'return' : 'pickup';
  let h: H;
  try { h = await api<H>('handover_get', { account_id: a.id, id, stage, unit: sp.unit ?? '' }); }
  catch (e) { return <div className="wrap narrow acct-page"><p><Link href="/account">Back to my account</Link></p><h1>{STAGE[stage]} check</h1><Notice kind="bad">{said(e)}</Notice></div>; }
  const m = h.mine; const done = !!m.completed_at;
  // is the renter ready? Read before the item changes hands (REQ-112)
  const ready = stage === 'pickup' && !done ? await api<Ready | null>('rental_ready', { account_id: a.id, id }).catch(() => null) : null;
  return (
    <div className="wrap narrow acct-page">
      <p><Link href={`/account/requests/${id}`}>Back to rental {h.number}</Link></p>
      <h1>{STAGE[stage]} check: {h.title}</h1>
      <p className="muted">Checklist: {m.checklist}. {m.by_role === 'lister' ? `Finishing it marks the item as ${stage === 'pickup' ? 'picked up' : 'returned'}.` : 'Your own record of the item, kept with the rental.'} Photos are seen only by the two of you and our Trust and Safety team.</p>
      {ready ? <div style={{ marginBottom: 20 }} data-testid="ready"><GoodToGo lines={ready.lines.map((l) => (l.href?.startsWith('#') ? { ...l, href: `/account/requests/${id}${l.href}` } : l))} what="the pickup" /></div> : null}
      {h.last && !m.photos.length ? <section className="card stack" aria-labelledby="last-h" style={{ marginBottom: 20 }} data-testid="last-return"><h2 id="last-h" style={{ marginTop: 0 }}>Still like at the last return?</h2>
        <p className="small muted">Your check of {stop(when(h.last.at))} If the item still looks like this, use these photos and answers. If not, take your own below.</p>
        <div className="row">{h.last.photos.map((ph) => <img key={ph.key} src={media(ph.key)} alt={`${m.items[ph.item]?.label ?? 'The item'}, at the last return`} width={120} height={90} loading="lazy" style={{ objectFit: 'cover' }} />)}</div>
        <Form action={handoverFromLast} submit="This is accurate" busyText="Adding"><input type="hidden" name="id" value={id} /></Form></section> : null}
      {!done ? <section className="card stack" aria-labelledby="ph-h" style={{ marginBottom: 20 }}><h2 id="ph-h" style={{ marginTop: 0 }}>1. Take the photos</h2><p className="small muted">Choose several at once, or take them here. They are sent while you carry on. Take them together, before the item changes hands.</p>
        <CheckPhotos request={id} stage={stage} items={m.items} photos={m.photos.map((ph) => ({ key: ph.key, item: ph.item }))} /></section> : null}
      {!done ? <details className="card" style={{ marginBottom: 20 }} open={!!m.serial} data-testid="check-serial-box"><summary>Serial number (optional)</summary>
        <div className="stack" style={{ marginTop: 10 }}><p className="small muted">For an item with a serial number or an IMEI: read it here, so both of you know it is the same item that comes back.</p>
          {m.serial ? <p className={m.serial_same === false ? 'note bad' : 'note'}>{serialWords(m)}</p> : null}
          <CheckSerial request={id} stage={stage} serial={m.serial ?? null} /></div></details> : null}
      {!done ? <h2>2. Tick what you see</h2> : null}
      {done ? <Results c={m} title="Your check (complete)" /> : (
        <PhotoForm key={Object.keys(m.results).length ? 'answered' : 'new'} what="check" group={`check:${id}:${stage}`} label={`The ${stage} check of ${h.number}`} href={`/account/requests/${id}/check?stage=${stage}`} go={`/account/requests/${id}`} submit={`Finish the ${stage} check`} busyText="Saving" testId="handover-form"
          needs={m.items.flatMap((it, i) => (it.photo ? [{ item: String(i), have: m.photos.filter((ph) => ph.item === i).length, min: 1, words: `Add a photo: ${it.label}.` }] : []))}>
          <input type="hidden" name="id" value={id} /><input type="hidden" name="stage" value={stage} /><input type="hidden" name="complete" value="true" />
          {m.items.map((it, i) => (
            <fieldset key={i} className="card stack" style={{ marginBottom: 12 }}>
              <legend>{it.label}</legend>
              {h.pickup ? <p className="small muted">At pickup: {h.pickup.results[i]?.ok === false ? `not fine${h.pickup.results[i]?.note ? `, ${h.pickup.results[i].note}` : ''}` : 'fine'}</p> : null}
              <div className="row"><label className="check"><input type="radio" name={`ok_${i}`} value="yes" defaultChecked={m.results[i]?.ok === true} required /> <span>Fine</span></label>
                <label className="check"><input type="radio" name={`ok_${i}`} value="no" defaultChecked={m.results[i]?.ok === false} /> <span>Not fine</span></label></div>
              <label className="field"><span>Note (optional)</span><input name={`note_${i}`} maxLength={300} defaultValue={m.results[i]?.note ?? ''} /></label>
              {m.photos.filter((ph) => ph.item === i).map((ph) => <img key={ph.key} src={media(ph.key)} alt={`${it.label}, photo`} width={120} height={90} style={{ objectFit: 'cover' }} />)}
            </fieldset>))}
        </PhotoForm>)}
      {h.other ? <><h2>The other side&rsquo;s check</h2><Results c={h.other} /></> : null}
    </div>
  );
}
