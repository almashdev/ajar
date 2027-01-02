import Link from 'next/link';
import { LISTER_TYPE, plainWords, sayState } from '@/features/staff/words';
import { asStaff } from '@/server/staff';
import { Do, Table, Contact } from '@/features/staff/ui';
import { when } from '@/lib/format';

interface Row { id: string; name: string; email: string; phone: string | null; lister_type: string | null; lister_status: string; answers: Record<string, string>; verified: boolean; created_at: string; listings: number }
export default async function Listers({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const status = (await searchParams).status ?? 'pending';
  const rows = await asStaff<Row[]>('staff_read', 'listers', { status });
  return (
    <>
      <h1>Lister profiles</h1>
      <ul className="chips">{[['pending', 'To review'], ['approved', 'Approved'], ['rejected', 'Not approved']].map(([k, l]) => <li key={k}><Link href={`/staff/listers?status=${k}`} aria-current={k === status ? 'page' : undefined}>{l}</Link></li>)}</ul>
      <Table empty="No profile here right now." head={['Lister', 'Type', 'Answers', 'Email', 'Listings', 'Joined', '']}
        ids={rows.map((r) => r.id)} rows={rows.map((a) => [<Link key="a" href={`/staff/accounts/${a.id}`}><Contact p={a} /></Link>, sayState(LISTER_TYPE, a.lister_type), <span key="x" className="small">{Object.entries(a.answers).map(([k, v]) => <span key={k}><strong>{plainWords(k)}:</strong> {v}<br /></span>)}</span>, a.verified ? 'Confirmed' : 'Not confirmed', a.listings, when(a.created_at),
          <div key="d" className="row">{a.lister_status !== 'approved' ? <Do name="lister_decide" values={{ id: a.id, approve: 'true' }} label="Approve" done="Approved. Waiting listings were checked and published." /> : null}
            {a.lister_status === 'pending' ? <details className="act"><summary className="btn btn--ghost btn--sm ghost sm">Ask for more</summary><Do name="lister_decide" values={{ id: a.id, ask: 'true' }} label="Send the question" done="Sent. The profile stays here until you decide."><label className="field"><span>What is missing (they read this)</span><textarea name="note" minLength={10} maxLength={1000} required /></label></Do></details> : null}
            {a.lister_status !== 'rejected' ? <details className="act"><summary className="btn btn--sm danger sm">Do not approve</summary><Do name="lister_decide" values={{ id: a.id, approve: 'false' }} label="Decline and tell them" variant="danger sm" confirm="Decline this lister? Their live listings are paused and they get an email." done="Declined. They were told why."><label className="field"><span>Why (they read this)</span><textarea name="note" minLength={10} maxLength={1000} required /></label></Do></details> : null}</div>])} />
    </>
  );
}
