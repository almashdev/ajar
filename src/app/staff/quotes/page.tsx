import Link from 'next/link';
import { asStaff, requireStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { day, dayRange, money } from '@/lib/format';

// Quote requests (YP-25): what renters asked listers to price, how many answered and which became rentals. Read only:
// renters and listers deal through their accounts.
interface Q { id: string; kind: 'quote' | 'wanted'; budget_cents: number | null; place: string | null; guest: boolean; matches: number; number: string; title: string; status: string; quantity: number; start_date: string; end_date: string; category: string | null; created_at: string; expires_at: string; invited: number; replies: number; low_cents: number | null; request_id: string | null }
const WANTED: Record<string, string> = { open: 'Watching', closed: 'Stopped', expired: 'Days passed', accepted: 'Rented' };
const STATUS: Record<string, string> = { open: 'Open', accepted: 'Accepted', closed: 'Closed by the renter', expired: 'Closed after 7 days' };
export default async function Quotes() {
  await requireStaff('/staff/quotes');
  const all = await asStaff<Q[]>('staff_read', 'quotes');
  const rows = all.filter((q) => q.kind === 'quote'), wanted = all.filter((q) => q.kind === 'wanted');
  return (<>
    <h1>Requests and quotes</h1>
    <h2>Wanted</h2>
    <p className="muted">What people could not find. We email them when a match is listed. Help them by hand: ask a rental shop, or find a lister. Several wants for one thing in one town show where Ajar needs listers.</p>
    <Table label="Wanted" head={['Number', 'Sent', 'What', 'Where', 'Days', 'Budget a day', 'Matches', 'Status', 'Action']} rows={wanted.map((q) => [q.number, day(q.created_at), <span key="t">{q.title}{q.quantity > 1 ? ` (${q.quantity})` : ''}<br /><span className="small muted">{q.category ?? 'No category'}{q.guest ? ', guest' : ''}</span></span>, q.place ?? 'Anywhere', dayRange(q.start_date, q.end_date), q.budget_cents ? money(q.budget_cents) : '', q.matches, WANTED[q.status] ?? q.status,
      q.status === 'open' ? <Do key="c" name="wanted_close" values={{ id: q.id }} label="Stop" variant="ghost sm" confirm="Stop this request? The person gets no more email about it." /> : ''])} empty="Nobody has asked yet." />
    <h2>Quote requests</h2>
    <p className="muted">Renters ask listers in a category for a price on a bigger or unusual need. An accepted quote becomes a rental waiting for the renter to sign and pay. Requests with no replies are a sign a category needs more listers.</p>
    <Table label="Quote requests" head={['Number', 'Sent', 'What', 'Category', 'Days', 'How many', 'Listers', 'Replies', 'Lowest', 'Status']} rows={rows.map((q) => [q.number, day(q.created_at), q.title, q.category ?? '', dayRange(q.start_date, q.end_date), q.quantity, q.invited, q.replies,
      q.low_cents ? money(q.low_cents) : '', q.request_id ? <Link href={`/staff/requests/${q.request_id}`}>{STATUS[q.status]}</Link> : STATUS[q.status] ?? q.status])} empty="No quote requests yet." />
  </>);
}
