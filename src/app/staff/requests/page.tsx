import Link from 'next/link';
import { asStaff } from '@/server/staff';
import { Table, Contact } from '@/features/staff/ui';
import { STATUS_WORDS, dayRange, money, when } from '@/lib/format';

export interface StaffRequest { paid_at: string | null; deposit_state: string | null; deposit_error: string | null; payout_state: string | null; units: number; instant: boolean; total_cents: number | null; renter_fee_cents: number | null; tax_cents: number | null; deposit_cents: number | null; commission_cents: number | null; lister_earnings_cents: number | null; id: string; number: string; status: string; start_date: string; end_date: string; days: number; subtotal_cents: number; currency: string; created_at: string; title: string; slug: string; answered_by: string | null; payment_mode: string | null;
  renter: { id: string; name: string; email: string; phone: string | null }; lister: { id: string; name: string; email: string; phone: string | null }; messages?: Array<{ from: string; body: string; at: string; staff_only: boolean }> }
const TABS: Array<[string, string]> = [['', 'Open'], ['new', 'Waiting'], ['accepted', 'Accepted'], ['confirmed', 'Confirmed'], ['declined', 'Declined'], ['cancelled', 'Cancelled'], ['expired', 'Expired']];
export default async function Requests({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const status = (await searchParams).status ?? '';
  const rows = await asStaff<StaffRequest[]>('staff_read', 'requests', { status });
  return (
    <>
      <h1>Rent requests</h1>
      <ul className="chips">{TABS.map(([k, l]) => <li key={k}><Link href={k ? `/staff/requests?status=${k}` : '/staff/requests'} aria-current={k === status ? 'page' : undefined}>{l}</Link></li>)}</ul>
      <Table head={['Request', 'Item', 'Renter', 'Lister', 'Days', 'Rental', 'Status', 'Sent']}
        rows={rows.map((r) => [<Link key="n" href={`/staff/requests/${r.id}`}>{r.number}</Link>, r.title, <Contact key="r" p={r.renter} />, <Contact key="l" p={r.lister} />, dayRange(r.start_date, r.end_date), money(r.subtotal_cents, r.currency), STATUS_WORDS[r.status] ?? r.status, when(r.created_at)])} />
    </>
  );
}
