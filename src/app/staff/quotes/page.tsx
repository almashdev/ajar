import Link from 'next/link';
import { asStaff, requireStaff } from '@/server/staff';
import { Table } from '@/features/staff/ui';
import { day, dayRange, money } from '@/lib/format';

// Quote requests (YP-25): what renters asked listers to price, how many answered and which became rentals. Read only:
// renters and listers deal through their accounts.
interface Q { id: string; number: string; title: string; status: string; quantity: number; start_date: string; end_date: string; category: string; created_at: string; expires_at: string; invited: number; replies: number; low_cents: number | null; request_id: string | null }
const STATUS: Record<string, string> = { open: 'Open', accepted: 'Accepted', closed: 'Closed by the renter', expired: 'Closed after 7 days' };
export default async function Quotes() {
  await requireStaff('/staff/quotes');
  const rows = await asStaff<Q[]>('staff_read', 'quotes');
  return (<>
    <h1>Quote requests</h1>
    <p className="muted">Renters ask listers in a category for a price on a bigger or unusual need. An accepted quote becomes a rental waiting for the renter to sign and pay. Requests with no replies are a sign a category needs more listers.</p>
    <Table label="Quote requests" head={['Number', 'Sent', 'What', 'Category', 'Days', 'How many', 'Listers', 'Replies', 'Lowest', 'Status']} rows={rows.map((q) => [q.number, day(q.created_at), q.title, q.category, dayRange(q.start_date, q.end_date), q.quantity, q.invited, q.replies,
      q.low_cents ? money(q.low_cents) : '', q.request_id ? <Link href={`/staff/requests/${q.request_id}`}>{STATUS[q.status]}</Link> : STATUS[q.status] ?? q.status])} empty="No quote requests yet." />
  </>);
}
