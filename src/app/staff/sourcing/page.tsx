import Link from 'next/link';
import { plainWords } from '@/features/staff/words';
import { asStaff, requireStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { when } from '@/lib/format';

// REQ-105: rental businesses imported from open data (free unclaimed accounts), the free account emails held until an
// Admin turns sending on (Admin settings, group sourcing), and the lead chase: requests nobody answered, passed on to a
// similar item. Every staff role reads it; the settings stay Admin only.
interface S {
  settings: Record<string, unknown>;
  totals: { businesses: number; hidden: number; claimed: number; items: number; stock: number; read: number; held: number; queued: number; opted_out: number; chasing: number };
  notes: Array<{ id: string; kind: 'claim' | 'remove' | 'fix'; name: string; email: string; message: string; status: string; created_at: string; business: string; slug: string; place: string; phone: string | null; website: string | null; claimed: boolean }>;
  regions: Array<{ place: string; last_run_at: string; outcome: string | null; businesses: number }>;
  businesses: Array<{ id: string; name: string; place: string; source: string; items: string | null; has_email: boolean; mail: string | null; claimed_at: string | null; opted_out_at: string | null; imported_at: string }>;
  chase: Array<{ chain_id: string; hop: number; status: string; title: string; created_at: string; due_at: string; request_id: string | null }>;
}
const ASK: Record<string, string> = { claim: 'Says it is their business', remove: 'Asks us to remove it', fix: 'Says something is wrong' };
const NOTE: Record<string, string> = { open: 'Open', linked: 'Claim link made', removed: 'Shop removed', done: 'Closed' };
const on = (v: unknown) => v === true || v === 'true';
export default async function Sourcing() {
  const st = await requireStaff('/staff/sourcing'), d = await asStaff<S>('staff_read', 'sourcing');
  const t = d.totals;
  return (
    <>
      <h1>Rental businesses</h1>
      <p className="muted">Import from open maps, all of Canada: {on(d.settings.sourcing_on) ? 'on' : 'off'}. Free account emails: {on(d.settings.sourced_claim_email_on) ? 'sending' : 'held, nothing is sent'}.{st.role === 'admin' ? <> Change both in <Link href="/admin/settings">Settings</Link>.</> : ' An Admin changes both.'}</p>
      <dl className="kv" data-testid="sourcing-totals"><dt>Businesses</dt><dd>{t.businesses} ({t.claimed} claimed, {t.opted_out} removed)</dd><dt>Hidden (doubtful or a second entry)</dt><dd>{t.hidden}</dd><dt>Kinds of item</dt><dd>{t.items}</dd><dt>Real items from their websites</dt><dd>{t.stock} ({t.read} shops read)</dd><dt>Emails held</dt><dd>{t.held}</dd><dt>Emails sent</dt><dd>{t.queued}</dd><dt>Requests being passed on</dt><dd>{t.chasing}</dd></dl>
      <h2>Notes about shops</h2>
      {d.notes.length ? <p className="small muted">Check who is asking before you act: call the shop on the phone number of its own website. Nothing here emails the shop.</p> : <p className="muted">No note yet. &ldquo;Is this your business?&rdquo; on a shop page sends one here.</p>}
      <div className="stack">{d.notes.map((n) => <section key={n.id} className="card stack" data-testid="shop-note-row">
        <h3 style={{ margin: 0 }}>{n.business} <span className={`badge ${n.status === 'open' ? 'warn' : ''}`}>{NOTE[n.status] ?? n.status}</span></h3>
        <p className="small muted">{ASK[n.kind]} · {n.place} · {when(n.created_at)}</p>
        <p>{n.name}, <a href={`mailto:${n.email}`} style={{ overflowWrap: 'anywhere' }}>{n.email}</a>{n.phone ? <> · shop phone {n.phone}</> : null}{n.message ? <><br />{n.message}</> : null}</p>
        {n.status === 'open' || (n.status === 'linked' && !n.claimed) ? <div className="row">
          {n.kind === 'claim' && !n.claimed ? <Do name="shop_note_do" values={{ id: n.id, do: 'link' }} label={n.status === 'linked' ? 'Make a new claim link' : 'Make a claim link'} /> : null}
          <Do name="shop_note_do" values={{ id: n.id, do: 'remove' }} label="Take the shop off" variant="ghost sm" confirm={`Take ${n.business} off Ajar? The imports will not bring it back.`} />
          <Do name="shop_note_do" values={{ id: n.id, do: 'done' }} label="Close the note" variant="ghost sm" /></div> : null}
      </section>)}</div>
      <h2>Lead chase</h2>
      <Table head={['Asked', 'Item', 'Step', 'Status', 'Next step after']} empty="No request is waiting." label="Lead chase"
        rows={d.chase.map((c) => [when(c.created_at), c.request_id ? <Link key="r" href={`/staff/requests/${c.request_id}`}>{c.title}</Link> : c.title, String(c.hop + 1), plainWords(c.status), c.status === 'waiting' ? when(c.due_at) : ''])} />
      <h2>Imported areas</h2>
      <Table head={['Place', 'Last run', 'Outcome', 'Businesses']} empty="No area imported yet." label="Imported areas" rows={d.regions.map((r) => [r.place, when(r.last_run_at), r.outcome ?? '', String(r.businesses)])} />
      <h2>Businesses</h2>
      <Table head={['Imported', 'Business', 'Place', 'Items', 'Email', 'Account']} empty="No business yet." label="Businesses"
        rows={d.businesses.map((b) => [when(b.imported_at), b.name, b.place, b.items ?? '', b.has_email ? (b.mail ?? 'held') : 'none on record', b.opted_out_at ? 'Removed' : b.claimed_at ? 'Claimed' : 'Unclaimed'])} />
    </>
  );
}
