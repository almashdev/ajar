import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { monthName } from '@/features/money/words';
import { api } from '@/lib/db/repo';
import { day, money } from '@/lib/format';
import { requireAccount } from '@/server/account';

// The monthly statements our team sent to this lister (0288).
export const metadata = privateMeta('My statements');
export default async function Statements() {
  const a = await requireAccount('/account/statements');
  const rows = await api<Array<{ id: string; month: string; currency: string; net_cents: number; sent_at: string }>>('statements', { account_id: a.id });
  return (
    <div className="wrap narrow acct-page">
      <p><Link href="/account/payouts">Back to my payouts</Link></p>
      <h1>My statements</h1>
      {rows.length ? <ul className="stack" style={{ listStyle: 'none', padding: 0 }} data-testid="statements">{rows.map((r) => <li key={r.id} className="card"><Link href={`/account/statements/${r.id}`}><strong>{monthName(r.month)}</strong></Link><br /><span className="small muted">{money(r.net_cents, r.currency)} open at the end of it. Sent {day(r.sent_at)}.</span></li>)}</ul>
        : <p className="muted">No statement yet. Our team sends one for a month in which you earned or were paid. Your rentals and payouts of today are on My payouts.</p>}
    </div>
  );
}
