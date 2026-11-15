import Link from 'next/link';
import { asStaff, requireStaff } from '@/server/staff';
import { Table } from '@/features/staff/ui';
import { day, money } from '@/lib/format';
import { CLAIM_KIND as KIND, CLAIM_STATE as STATE } from '@/features/handover/words';

// Claims: open ones first (Trust and Safety decide, Finance or Admin collect from the deposit hold), then the latest answered.
interface Row { id: string; number: string; title?: string; kind: string; status: string; amount_cents: number; approved_cents?: number | null; created_at?: string; decided_at?: string | null }
export default async function Claims() {
  await requireStaff('/staff/claims');
  const c = await asStaff<{ open: Row[]; recent: Row[] }>('staff_read', 'claims');
  return (<>
    <h1>Claims</h1>
    <p className="muted">A lister opens a claim while the item is out or within the return window. The rental and its deposit hold wait until it is decided.</p>
    <Table label="Open claims" empty="No open claims." head={['Rental', 'Item', 'Kind', 'Asked', 'State', 'Opened']} rows={c.open.map((x) => [<Link key="n" href={`/staff/claims/${x.id}`}>{x.number}</Link>, x.title ?? '', KIND[x.kind] ?? x.kind,
      money(x.approved_cents ?? x.amount_cents), STATE[x.status] ?? x.status, x.created_at ? day(x.created_at) : ''])} />
    <h2>Recently answered</h2>
    <Table label="Answered claims" empty="Nothing answered yet." head={['Rental', 'Kind', 'Amount', 'Result', 'When']} rows={c.recent.map((x) => [<Link key="n" href={`/staff/claims/${x.id}`}>{x.number}</Link>, KIND[x.kind] ?? x.kind, money(x.amount_cents), STATE[x.status] ?? x.status, x.decided_at ? day(x.decided_at) : ''])} />
  </>);
}
