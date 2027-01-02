import { stop } from '@almash/kit/time';
import { Fragment } from 'react';
import Link from 'next/link';
import { plainWords } from '@/features/staff/words';
import { asStaff, requireStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { PhoneLine } from '@/features/staff/CallButton';
import { dayRange, when, sayPhone } from '@/lib/format';
import { inviteRows, inviteState, whoWord, type Invites, type Passed } from '@/features/leads/staff';
import { renderEmail } from '@/emails/templates';
import { SITE } from '@/lib/site-seo';
import { CLAIM_WORDS, claimActs, claimLine, type ClaimRow } from '@almash/kit/claim';

// REQ-105: rental businesses imported from open data (free unclaimed accounts), the free account emails held until an
// Admin turns sending on (Admin settings, group sourcing), and the lead chase: requests nobody answered, passed on to a
// similar item. Every staff role reads it; the settings stay Admin only.
interface S {
  settings: Record<string, unknown>;
  totals: { businesses: number; hidden: number; claimed: number; items: number; stock: number; read: number; photo_items: number; photos: number; photo_shops: number; photos_off: number; held: number; queued: number; opted_out: number; chasing: number };
  claims: ClaimRow[]; invites: Invites; requests: Passed;
  notes: Array<{ id: string; kind: 'claim' | 'photos' | 'remove' | 'fix'; name: string; email: string; message: string; status: string; created_at: string; business: string; slug: string; place: string; phone: string | null; website: string | null; claimed: boolean }>;
  regions: Array<{ place: string; last_run_at: string; outcome: string | null; businesses: number }>;
  businesses: Array<{ id: string; name: string; place: string; source: string; items: string | null; has_email: boolean; mail: string | null; claimed_at: string | null; opted_out_at: string | null; imported_at: string }>;
  chase: Array<{ chain_id: string; hop: number; status: string; title: string; created_at: string; due_at: string; request_id: string | null }>;
}
const ASK: Record<string, string> = { claim: 'Says it is their business', photos: 'Asks us to remove the photos', remove: 'Asks us to remove it', fix: 'Says something is wrong' };
const NOTE: Record<string, string> = { open: 'Open', linked: 'Claim link sent', removed: 'Shop removed', done: 'Closed' };
const docName = (i: number, n: number) => (n === 1 ? 'Open the document' : `Open document ${n - i}`);
const MAY_CLAIM = new Set(['admin', 'support', 'marketing']);
const on = (v: unknown) => v === true || v === 'true';
export default async function Sourcing() {
  const st = await requireStaff('/staff/sourcing'), d = await asStaff<S>('staff_read', 'sourcing');
  const t = d.totals, v = d.invites, q = d.requests;
  const sample = v.sample ? { ...v.sample, token: 'preview', remove: 'preview', found_url: v.sample.found_url ?? 'the page that shows the address', address: v.address || 'our mailing address (still empty)', contact: v.contact } : null;
  const mail = st.role === 'admin' && sample ? renderEmail('business_claim_invite', sample, SITE.origin) : null;
  return (
    <>
      <h1>Rental businesses</h1>
      <p className="muted">Import from open maps, all of Canada: {on(d.settings.sourcing_on) ? 'on' : 'off'}. Free account emails: {on(d.settings.sourced_claim_email_on) ? 'sending' : 'held, nothing is sent'}.{st.role === 'admin' ? <> Change both in <Link href="/admin/settings">Settings</Link>.</> : ' An Admin changes both.'}</p>
      <dl className="kv" data-testid="sourcing-totals"><dt>Businesses</dt><dd>{t.businesses} ({t.claimed} claimed, {t.opted_out} removed)</dd><dt>Hidden (doubtful or a second entry)</dt><dd>{t.hidden}</dd><dt>Kinds of item</dt><dd>{t.items}</dd><dt>Real items from their websites</dt><dd>{t.stock} ({t.read} shops read)</dd><dt>Photos from their websites</dt><dd>{t.photos} on {t.photo_items} items of {t.photo_shops} shops ({t.photos_off} shops said no)</dd></dl>
      <h2>Requests</h2>
      <dl className="kv" data-testid="pass-totals"><dt>Requests followed</dt><dd>{q.asked}</dd><dt>Passed on</dt><dd>{q.passed_on} {q.passed_on === 1 ? 'time' : 'times'}</dd><dt>Answered with a yes</dt><dd>{q.answered}</dd><dt>Waiting now</dt><dd>{q.waiting}</dd></dl>
      {q.finish.length ? <><h3>Bookings to finish</h3><p className="small muted">A business said yes. Confirm the pickup and the price with both, then close the To do. Do not give either side the other’s details.</p>
        <div className="stack">{q.finish.map((f) => <section key={f.chain_id} data-row={f.chain_id} className="card stack" data-testid="book-finish"><h4 style={{ margin: 0 }}>{f.title}, {dayRange(f.start_date, f.end_date)}</h4>
          <p className="small">{f.renter}{' · '}<a href={`mailto:${f.renter_email}`}>{f.renter_email}</a></p>{f.renter_phone ? <PhoneLine phone={f.renter_phone} kind="ask" id={f.chain_id} label="Call the renter" /> : null}
          <p className="small">{f.business}{f.business_phone ? <> · <a href={`tel:${f.business_phone.replace(/[^+0-9]/g, '')}`}>{sayPhone(f.business_phone)}</a></> : null}</p>
          <p className="small muted">{f.needs}</p></section>)}</div></> : null}
      <h3>Shops to phone for a renter</h3>
      <p className="small muted">These renters asked a shop that has not joined, or everyone on Ajar was asked. Phone the nearest shop, then press what it said: the renter is told at once.</p>
      {q.calls.length ? <div className="stack">{q.calls.map((c) => <section key={c.chain_id} data-row={c.chain_id} className="card stack" data-testid="lead-call"><h4 style={{ margin: 0 }}>{c.title}, {dayRange(c.start_date, c.end_date)}</h4>
        <p className="small muted">{c.renter} asked {stop(when(c.created_at))} {c.needs}</p>
        <p className="small"><a href={`mailto:${c.renter_email}`}>{c.renter_email}</a></p>{c.renter_phone ? <PhoneLine phone={c.renter_phone} kind="ask" id={c.chain_id} label="Call the renter" /> : null}
        {c.shops.length ? c.shops.map((s) => <div key={s.item_id} className="row"><span>{whoWord(s)} {s.phone ? <a href={`tel:${s.phone.replace(/[^+0-9]/g, '')}`}>{sayPhone(s.phone)}</a> : null}</span>
          <Do name="lead_call" values={{ chain_id: c.chain_id, item_id: s.item_id, answer: 'yes' }} label="It said yes" confirm={`Tell ${c.renter_first} that ${s.name} said yes?`} /><Do name="lead_call" values={{ chain_id: c.chain_id, item_id: s.item_id, answer: 'no' }} label="It said no" variant="ghost sm" /></div>) : <p className="small">No shop nearby has a phone number on record.</p>}</section>)}</div> : <p className="muted">Nobody to phone.</p>}
      <h2>Invitations</h2>
      <p data-testid="invite-state">{inviteState(v)}</p>
      <dl className="kv" data-testid="invite-totals"><dt>Ready</dt><dd>{v.ready}</dd><dt>Held</dt><dd>{v.held}{v.why.length ? <span className="small muted"> ({v.why.map((w) => `${w.n}: ${w.why}`).join('; ')})</span> : null}</dd><dt>No email on record</dt><dd>{v.no_email}</dd>{inviteRows(v).map(([k, n]) => <Fragment key={k}><dt>{k}</dt><dd>{n}</dd></Fragment>)}</dl>
      {mail ? <details><summary>See the email</summary><p className="small muted">From {v.from}. Subject: {mail.subject}</p><iframe className="mail-preview" title="The invitation email" sandbox="" srcDoc={mail.html} data-testid="invite-preview" /></details> : null}
      <h2 id="claims">Claims</h2>
      <p className="small muted">{d.claims.length ? 'A shop takes over its page. Most prove it with a link to the address on their own website. For the others: find the phone number on the website of the shop, call it, and ask. Never use a number the person gives you.' : 'No claim yet. "Claim this business" on a shop page starts one.'}</p>
      <div className="stack">{d.claims.map((c) => <section key={c.id} data-row={c.id} className="card stack" data-testid="claim-row" data-status={c.status}>
        <h3 style={{ margin: 0 }}><Link href={`/shops/${c.slug}`}>{c.business}</Link> <span className={`badge ${c.status === 'check' ? 'warn' : ''}`}>{CLAIM_WORDS[c.status]}</span></h3>
        <p className="small muted">{c.place ? `${c.place} · ` : ''}{when(c.created_at)}</p>
        <p style={{ overflowWrap: 'anywhere' }}>{claimLine(c)}</p>
        <p className="row small">{c.website ? <a href={c.website} rel="nofollow noopener noreferrer" target="_blank">Its website</a> : null}{MAY_CLAIM.has(st.role) ? c.docs.map((x, i) => <a key={x.id} href={`/staff/file?kind=claim&id=${x.id}`} target="_blank" rel="noopener">{docName(i, c.docs.length)}, {when(x.at)}</a>) : null}</p>
        {MAY_CLAIM.has(st.role) ? claimActs(c, st.role === 'admin').map((x) => <details key={x.do}><summary>{x.label}</summary>
          <Do name="shop_claim_do" values={{ id: c.id, do: x.do }} label={x.label} variant={x.quiet ? 'ghost sm' : 'sm'} confirm={x.confirm}><label className="field"><span>{x.note}</span><input name="note" minLength={5} maxLength={500} required /></label></Do></details>) : null}
      </section>)}</div>
      <h2>Notes about shops</h2>
      {d.notes.length ? <p className="small muted">Check who is asking before you act: call the shop on the phone number of its own website. Only the claim link is sent by email, to the address in the note.</p> : <p className="muted">No note yet. &ldquo;Is this your business?&rdquo; on a shop page sends one here.</p>}
      <div className="stack">{d.notes.map((n) => <section key={n.id} data-row={n.id} className="card stack" data-testid="shop-note-row">
        <h3 style={{ margin: 0 }}>{n.business} <span className={`badge ${n.status === 'open' ? 'warn' : ''}`}>{NOTE[n.status] ?? n.status}</span></h3>
        <p className="small muted">{ASK[n.kind]} · {n.place} · {when(n.created_at)}</p>
        <p>{n.name}, <a href={`mailto:${n.email}`} style={{ overflowWrap: 'anywhere' }}>{n.email}</a>{n.phone ? <> · shop phone {sayPhone(n.phone)}</> : null}{n.message ? <><br />{n.message}</> : null}</p>
        {n.status === 'open' || (n.status === 'linked' && !n.claimed) ? <div className="row">
          {n.kind === 'claim' && !n.claimed && MAY_CLAIM.has(st.role) ? <details><summary>{n.status === 'linked' ? 'Send a new claim link' : 'Send the claim link'}</summary>
            <Do name="shop_note_do" values={{ id: n.id, do: 'link' }} label={n.status === 'linked' ? 'Send a new claim link' : 'Send the claim link'} variant="sm" confirm={`Send ${n.email} the link to ${n.business}?`}><label className="field"><span>Who answered, at which number?</span><input name="note" minLength={5} maxLength={500} required /></label></Do></details> : null}
          <Do name="shop_note_do" values={{ id: n.id, do: 'photos' }} label="Take the photos off" variant="ghost sm" confirm={`Take the photos of ${n.business} off Ajar for good? The shop stays.`} />
          <Do name="shop_note_do" values={{ id: n.id, do: 'remove' }} label="Take the shop off" variant="ghost sm" confirm={`Take ${n.business} off Ajar? The imports will not bring it back.`} />
          <Do name="shop_note_do" values={{ id: n.id, do: 'done' }} label="Close the note" variant="ghost sm" /></div> : null}
      </section>)}</div>
      <h2>Every step</h2>
      <Table head={['Asked', 'Item', 'Step', 'Status', 'Next step after']} empty="No request is waiting." label="Every step"
        rows={d.chase.map((c) => [when(c.created_at), c.request_id ? <Link key="r" href={`/staff/requests/${c.request_id}`}>{c.title}</Link> : c.title, String(c.hop + 1), plainWords(c.status), c.status === 'waiting' ? when(c.due_at) : ''])} />
      <h2>Imported areas</h2>
      <Table head={['Place', 'Last run', 'Outcome', 'Businesses']} empty="No area imported yet." label="Imported areas" rows={d.regions.map((r) => [r.place, when(r.last_run_at), r.outcome ?? '', String(r.businesses)])} />
      <h2>Businesses</h2>
      <Table head={['Imported', 'Business', 'Place', 'Items', 'Email', 'Account']} empty="No business yet." label="Businesses"
        rows={d.businesses.map((b) => [when(b.imported_at), b.name, b.place, b.items ?? '', b.has_email ? (b.mail ?? 'held') : 'none on record', b.opted_out_at ? 'Removed' : b.claimed_at ? 'Claimed' : 'Unclaimed'])} />
    </>
  );
}
