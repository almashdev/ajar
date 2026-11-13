import Link from 'next/link';
import { asStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { when } from '@/lib/format';

interface Lead { id: string; created_at: string; status: string; source: string; form: string; name: string | null; email: string | null; phone: string | null; message: string | null; owner: string | null; owner_id: string | null }
export default async function Leads({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const status = (await searchParams).status ?? '';
  const rows = await asStaff<Lead[]>('staff_read', 'leads', { status });
  return (
    <>
      <h1>Leads</h1>
      <ul className="chips">{[['', 'Open'], ['new', 'New'], ['contacted', 'Contacted'], ['won', 'Won'], ['lost', 'Lost'], ['spam', 'Spam']].map(([k, l]) => <li key={k}><Link href={k ? `/staff/leads?status=${k}` : '/staff/leads'} aria-current={k === status ? 'page' : undefined}>{l}</Link></li>)}</ul>
      <Table head={['Lead', 'From', 'Message', 'Status', 'Owner', 'Came in', '']}
        rows={rows.map((l) => [<Link key="l" href={`/staff/leads/${l.id}`}>{l.name ?? 'No name'}</Link>, `${l.form} form`, <span key="m" className="small">{(l.message ?? '').slice(0, 120)}</span>, l.status, l.owner ?? 'Unassigned', when(l.created_at),
          l.owner_id ? null : <Do key="t" name="lead_assign" values={{ id: l.id }} label="Take it" done="It is yours." />])} />
    </>
  );
}
