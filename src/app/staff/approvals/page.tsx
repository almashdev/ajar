import Link from 'next/link';
import { asStaff, requireStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { money, when } from '@/lib/format';

// Approvals: card refunds above the Finance limit wait here for an Admin other than the person who asked. Finance
// sees the queue; only an Admin decides.
interface A { refunds: Array<{ id: string; number: string; request_id: string; amount_cents: number; reason: string; asked_by: string | null; mine: boolean; created_at: string }>;
  recent: Array<{ id: string; number: string; amount_cents: number; status: string; asked_by: string; decided_by: string | null; decided_at: string | null }>; limit_cents: number; admin: boolean }
const STATE: Record<string, string> = { approved: 'Approved, sending', sending: 'Sending', done: 'Refunded', declined: 'Declined', failed: 'Failed at the provider' };
export default async function Approvals() {
  await requireStaff('/staff/approvals');
  const a = await asStaff<A>('staff_read', 'approvals');
  return (
    <>
      <h1>Refund approvals</h1>
      <p className="muted">Finance refunds up to {money(a.limit_cents)} at once. Above that, an Admin other than the person who asked approves it here.</p>
      <h2>Waiting</h2>
      <Table label="Waiting" head={['Rental', 'Amount', 'Why', 'Asked by', 'When', '']} empty="Nothing waits for approval." ids={a.refunds.map((r) => r.id)} rows={a.refunds.map((r) => [<Link key="r" href={`/staff/requests/${r.request_id}`}>{r.number}</Link>, money(r.amount_cents), r.reason, r.asked_by ?? '', when(r.created_at),
        a.admin && !r.mine ? <span key="d" className="row"><Do name="refund_decide" values={{ id: r.id, approve: 'true' }} label="Approve" confirm={`Refund ${money(r.amount_cents)} to the renter's card?`} /><Do name="refund_decide" values={{ id: r.id, approve: 'false' }} label="Decline" variant="ghost sm" confirm="Decline this refund?" /></span>
          : <span key="d" className="small muted">{r.mine ? 'You asked for it or lowered the price: another Admin decides' : 'An Admin decides'}</span>])} />
      <h2>Recent</h2>
      <Table label="Recent" head={['Rental', 'Amount', 'State', 'Asked by', 'Decided by', 'When']} empty="No refunds yet." rows={a.recent.map((r) => [r.number, money(r.amount_cents), STATE[r.status] ?? r.status, r.asked_by, r.decided_by ?? 'By the rules', r.decided_at ? when(r.decided_at) : ''])} />
    </>
  );
}
