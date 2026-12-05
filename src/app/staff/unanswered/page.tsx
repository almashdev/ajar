import Link from 'next/link';
import { asStaff } from '@/server/staff';
import { Table } from '@/features/staff/ui';
import { when } from '@/lib/format';

interface U { kind: 'request' | 'message' | 'lead'; id: string; label: string; since: string; url: string; owner: string | null }
const KIND = { request: 'Rent request', message: 'Message', lead: 'Lead' } as const;
// Everyone who is waiting on us, longest wait first: rent requests nobody answered, messages with no reply for an hour, new leads nobody owns.
export default async function Unanswered() {
  const rows = await asStaff<U[]>('staff_read', 'unanswered');
  return (
    <>
      <h1>Unanswered</h1>
      <p className="muted">Longest wait first. Answer from the request page; the person is told by email.</p>
      <Table head={['Waiting since', 'What', 'Kind', 'Owner']} empty="Nobody is waiting. Good work." label="Unanswered"
        rows={rows.map((u) => [when(u.since), <Link key="l" href={u.url}>{u.label}</Link>, <span key="k" className={`badge ${u.kind === 'lead' ? '' : 'warn'}`}>{KIND[u.kind]}</span>, u.owner ?? 'Nobody yet'])} />
    </>
  );
}
