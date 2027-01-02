import Link from 'next/link';
import { notFound } from 'next/navigation';
import { privateMeta } from '@/features/account/AuthShell';
import { PrintButton } from '@/features/money/PrintButton';
import { StatementView } from '@/features/money/StatementView';
import { monthName, type Statement } from '@/features/money/words';
import { api } from '@/lib/db/repo';
import { day } from '@/lib/format';
import { requireAccount } from '@/server/account';

export const metadata = privateMeta('My statement');
export default async function OneStatement({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, a = await requireAccount(`/account/statements/${id}`);
  const s = /^[0-9a-f-]{36}$/.test(id) ? await api<Statement | null>('statement', { account_id: a.id, id }) : null;
  if (!s) notFound();
  return (
    <div className="wrap narrow acct-page">
      <p className="noprint"><Link href="/account/statements">All my statements</Link></p>
      <h1>Statement for {monthName(s.month)}</h1>
      <p className="small muted">{s.lister}. Sent by Ajar {day(s.sent_at)}.</p>
      <StatementView s={s} />
      <PrintButton />
      <p className="small muted noprint">Is something wrong? Answer the email this statement came with. What changes later is on your next statement.</p>
    </div>
  );
}
