import Link from 'next/link';
import { asStaff } from '@/server/staff';
import { Table } from '@/features/staff/ui';
import { when } from '@/lib/format';

// REQ-105: rental businesses imported from open data (free unclaimed accounts), the free account emails held until an
// Admin turns sending on (Admin settings, group sourcing), and the lead chase: requests nobody answered, passed on to a
// similar item. Every staff role reads it; the settings stay Admin only.
interface S {
  settings: Record<string, unknown>;
  totals: { businesses: number; hidden: number; claimed: number; items: number; held: number; queued: number; opted_out: number; chasing: number };
  feeds: Array<{ source: string; release: string | null; last_run_at: string | null; outcome: string | null }>;
  regions: Array<{ place: string; last_run_at: string; outcome: string | null; businesses: number }>;
  businesses: Array<{ id: string; name: string; place: string; source: string; items: string | null; has_email: boolean; mail: string | null; claimed_at: string | null; opted_out_at: string | null; imported_at: string }>;
  chase: Array<{ chain_id: string; hop: number; status: string; title: string; created_at: string; due_at: string; request_id: string | null }>;
}
const on = (v: unknown) => v === true || v === 'true';
export default async function Sourcing() {
  const d = await asStaff<S>('staff_read', 'sourcing');
  const t = d.totals;
  return (
    <>
      <h1>Rental businesses</h1>
      <p className="muted">Import from OpenStreetMap and Overture Maps: {on(d.settings.sourcing_on) ? 'on' : 'off'}. Free account emails: {on(d.settings.sourced_claim_email_on) ? 'sending' : 'held, nothing is sent'}. Change both in <Link href="/admin/settings">Admin settings</Link>.</p>
      <dl className="kv" data-testid="sourcing-totals"><dt>Businesses</dt><dd>{t.businesses} ({t.claimed} claimed, {t.opted_out} removed)</dd><dt>Hidden (doubtful or a second entry)</dt><dd>{t.hidden}</dd><dt>Kinds of item</dt><dd>{t.items}</dd><dt>Emails held</dt><dd>{t.held}</dd><dt>Emails sent</dt><dd>{t.queued}</dd><dt>Requests being passed on</dt><dd>{t.chasing}</dd></dl>
      <h2>Lead chase</h2>
      <Table head={['Asked', 'Item', 'Step', 'Status', 'Next step after']} empty="No request is waiting." label="Lead chase"
        rows={d.chase.map((c) => [when(c.created_at), c.request_id ? <Link key="r" href={`/staff/requests/${c.request_id}`}>{c.title}</Link> : c.title, String(c.hop + 1), c.status, c.status === 'waiting' ? when(c.due_at) : ''])} />
      <h2>Overture Maps</h2>
      <Table head={['Last run', 'Outcome']} empty="Not read yet." label="Overture Maps" rows={d.feeds.filter((f) => f.last_run_at).map((f) => [when(f.last_run_at!), f.outcome ?? ''])} />
      <h2>Imported areas</h2>
      <Table head={['Place', 'Last run', 'Outcome', 'Businesses']} empty="No area imported yet." label="Imported areas" rows={d.regions.map((r) => [r.place, when(r.last_run_at), r.outcome ?? '', String(r.businesses)])} />
      <h2>Businesses</h2>
      <Table head={['Imported', 'Business', 'Place', 'Items', 'Email', 'Account']} empty="No business yet." label="Businesses"
        rows={d.businesses.map((b) => [when(b.imported_at), b.name, b.place, b.items ?? '', b.has_email ? (b.mail ?? 'held') : 'none on record', b.opted_out_at ? 'Removed' : b.claimed_at ? 'Claimed' : 'Unclaimed'])} />
    </>
  );
}
