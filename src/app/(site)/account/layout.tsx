import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { api } from '@/lib/db/repo';
import { currentAccount } from '@/server/account';
import { settle } from '@/lib/settle';
import { DataChecks, TermsNotice, type DataCheck, type TermsNoticeData } from '@/features/account/Notices';

// Every account page: the sign-in gate, the terms notice (one click, logged) and the data checks. The gate runs here,
// above the account skeleton's Suspense boundary, so a signed-out visitor gets a real 307 (never a streamed 200 with a
// meta refresh), and a database that does not answer shows the error page, never a sign-in form to someone signed in; the proxy turns away visitors with no session cookie at all before this. The notice and the checks
// can never take a page down: on an error the page shows without them.
export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  const [a, h] = await Promise.all([currentAccount(), headers()]);
  if (!a) redirect(`/sign-in?next=${encodeURIComponent(h.get('x-path') ?? '/account')}`);
  const [t, d] = await Promise.all([
    settle(api<{ notice: TermsNoticeData | null }>('terms_pending', { account_id: a.id }), { notice: null }, 'terms notice'),
    settle(api<{ checks: DataCheck[] }>('data_checks', { account_id: a.id }), { checks: [] }, 'data checks')]);
  return (<>
    <DataChecks checks={d.checks} path={h.get('x-path') ?? ''} />
    {children}
    {a.acting ? null : <TermsNotice notice={t.notice} />}
  </>);
}
