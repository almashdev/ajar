import { headers } from 'next/headers';
import { api } from '@/lib/db/repo';
import { currentAccount } from '@/server/account';
import { settle } from '@/lib/settle';
import { DataChecks, TermsNotice, type DataCheck, type TermsNoticeData } from '@/features/account/Notices';

// Every account page: the terms notice (one click, logged) and the data checks. Neither can take a page down: on an
// error the page shows without them.
export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  const a = await currentAccount().catch(() => null);
  if (!a) return <>{children}</>;
  const [t, d, h] = await Promise.all([
    settle(api<{ notice: TermsNoticeData | null }>('terms_pending', { account_id: a.id }), { notice: null }, 'terms notice'),
    settle(api<{ checks: DataCheck[] }>('data_checks', { account_id: a.id }), { checks: [] }, 'data checks'), headers()]);
  return (<>
    <DataChecks checks={d.checks} path={h.get('x-path') ?? ''} />
    {children}
    {a.acting ? null : <TermsNotice notice={t.notice} />}
  </>);
}
