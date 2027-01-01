import Link from 'next/link';
import { LISTER_STATE, sayState } from '@/features/staff/words';
import { asStaff } from '@/server/staff';
import { Table } from '@/features/staff/ui';
import { sayPhone, when } from '@/lib/format';

interface Acc { id: string; name: string; email: string; phone: string | null; lister_status: string; verified: boolean; suspended: boolean; created_at: string }
export default async function Accounts({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const q = ((await searchParams).q ?? '').slice(0, 80);
  const rows = await asStaff<Acc[]>('staff_read', 'accounts', { q });
  return (
    <>
      <h1>Accounts</h1>
      <form className="toolbar" action="/staff/accounts" method="get" role="search"><label className="field"><span>Name, email or phone in +1 form</span><input type="search" name="q" defaultValue={q} /></label><button className="btn btn--primary">Search</button></form>
      <Table list={{ find: false }} empty="Nobody matches. Try part of the name or the whole email." head={['Name', 'Email', 'Phone', 'Lister', 'Email confirmed', 'Joined']}
        rows={rows.map((a) => [<Link key="a" href={`/staff/accounts/${a.id}`}>{a.name}{a.suspended ? ' (suspended)' : ''}</Link>, a.email.endsWith('@sourced.ajar.rent') ? 'None on record' : a.email, a.phone ? sayPhone(a.phone) : '', sayState(LISTER_STATE, a.lister_status), a.verified ? 'Yes' : 'No', when(a.created_at)])} />
    </>
  );
}
