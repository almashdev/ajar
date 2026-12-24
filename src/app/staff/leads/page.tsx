import Link from 'next/link';
import { LEAD_STATE, plainWords, sayState } from '@/features/staff/words';
import { asStaff, requireStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { when } from '@/lib/format';
import { LeadDashboard } from '@almash/kit/lead-dashboard/view';
import { rangeOf, type LeadDashboardData } from '@almash/kit/lead-dashboard';
import '@almash/kit/lead-dashboard/lead-dashboard.css';

interface Lead { id: string; created_at: string; status: string; source: string; form: string; name: string | null; email: string | null; phone: string | null; message: string | null; owner: string | null; owner_id: string | null }
interface Side { id: string; name: string | null; email: string | null; phone: string | null; source: string; created_at: string }
interface Dup { keep: Side; other: Side; same: string }
export default async function Leads({ searchParams }: { searchParams: Promise<{ status?: string; view?: string; range?: string }> }) {
  const q = await searchParams, status = q.status ?? '', mayDash = (await requireStaff('/staff/leads')).role !== 'trust_safety', dash = mayDash && q.view === 'dashboard';
  const chips = <ul className="chips">{[['', 'Open'], ['new', 'New'], ['contacted', 'Contacted'], ['won', 'Won'], ['lost', 'Lost'], ['spam', 'Spam'], ['merged', 'Merged']].map(([k, l]) => <li key={k}><Link href={k ? `/staff/leads?status=${k}` : '/staff/leads'} aria-current={!dash && k === status ? 'page' : undefined}>{l}</Link></li>)}{mayDash ? <li><Link href="/staff/leads?view=dashboard" aria-current={dash ? 'page' : undefined}>Dashboard</Link></li> : null}</ul>;
  if (dash) {
    const d = await asStaff<LeadDashboardData>('staff_read', 'lead_dashboard', { range: rangeOf(q.range) });
    return <><h1>Leads</h1>{chips}<LeadDashboard d={d} base="/staff/leads?view=dashboard" words={{ request: 'Rent requests', win: 'Rentals', money: 'Rental value' }} /></>;
  }
  const [rows, dup] = await Promise.all([asStaff<Lead[]>('staff_read', 'leads', { status }), asStaff<{ rows: Dup[] }>('staff_read', 'lead_duplicates').catch(() => ({ rows: [] as Dup[] }))]);
  return (
    <>
      <h1>Leads</h1>
      {chips}
      <Table empty="No leads here." head={['Lead', 'From', 'Message', 'Status', 'Owner', 'Came in', '']}
        rows={rows.map((l) => [<Link key="l" href={`/staff/leads/${l.id}`}>{l.name ?? 'No name'}</Link>, `${plainWords(l.form)} form, ${l.source.replace(/_/g, ' ')}`, <span key="m" className="small">{(l.message ?? '').slice(0, 120)}</span>, sayState(LEAD_STATE, l.status), l.owner ?? 'Unassigned', when(l.created_at),
          l.owner_id ? null : <Do key="t" name="lead_assign" values={{ id: l.id }} label="Take it" done="It is yours." />])} />
      {dup.rows.length ? <section className="card stack" style={{ marginTop: 16 }} data-testid="lead-duplicates"><h2 style={{ marginTop: 0 }}>Possible duplicates ({dup.rows.length})</h2>
        <p className="small muted">The same email or phone number came in more than once. Merging keeps the first lead with the notes, details and sources of both.</p>
        <ul className="thread">{dup.rows.map((d) => <li key={d.other.id}><small>Same {d.same}: {d.same === 'email' ? d.keep.email : d.keep.phone}</small>
          <p><Link href={`/staff/leads/${d.keep.id}`}>{d.keep.name ?? 'No name'}</Link> ({d.keep.source.replace(/_/g, ' ')}, {when(d.keep.created_at)}) and <Link href={`/staff/leads/${d.other.id}`}>{d.other.name ?? 'No name'}</Link> ({d.other.source.replace(/_/g, ' ')}, {when(d.other.created_at)})</p>
          <Do name="lead_merge" values={{ keep: d.keep.id, other: d.other.id }} label="Merge into the first" confirm="Merge these two leads? The later one is closed as merged." done="Merged." /></li>)}</ul></section> : null}
    </>
  );
}
