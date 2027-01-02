import Link from 'next/link';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { RowAsked } from '@almash/kit/list/tools';
import { KeepPlace } from '@almash/kit/ui/keep-place';
import { api } from '@/lib/db/repo';
import { currentAccount } from '@/server/account';
import { accountChecks, unreadUpdates } from '@/server/account-state';
import { storeHost } from '@/server/store';
import { settle } from '@/lib/settle';
import { TermsNotice, type TermsNoticeData } from '@/features/account/Notices';
import { AccountNav } from '@/features/account/AccountNav';
import { AccountLive } from '@/features/account/AccountLive';
import { CheckLine } from '@/features/account/CheckLine';
import { TableCards } from '@/features/staff/TableCards';

// Every account page: the sign-in gate, the account menu, one line for anything unfinished, and the terms notice (one click,
// logged). The gate runs here, above the account skeleton's Suspense boundary, so a signed-out visitor gets a real 307 (never a
// streamed 200 with a meta refresh); the proxy turns away visitors with no session cookie at all before this. The notice
// and the checks can never take a page down: on an error the page shows without them. On a store's own address only the
// rental page is served, so the frame there is a way back and nothing of Ajar's menu.
export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  const [a, h, store] = await Promise.all([currentAccount(), headers(), storeHost()]);
  if (!a) redirect(`/sign-in?next=${encodeURIComponent(h.get('x-path') ?? '/account')}`);
  const [t, checks, unread] = await Promise.all([
    settle(api<{ notice: TermsNoticeData | null }>('terms_pending', { account_id: a.id }), { notice: null }, 'terms notice'),
    store ? [] : accountChecks(a.id), store ? 0 : unreadUpdates(a.id)]);
  const notice = a.acting ? null : <TermsNotice notice={t.notice} />;
  if (store) return <><p className="wrap narrow" style={{ paddingTop: 16, marginBottom: 0 }}><Link href="/account">Back to my rentals</Link></p>{children}{notice}<KeepPlace /><AccountLive /></>;
  return (
    <div className="acct">
      <AccountNav status={a.lister_status} unread={unread} />
      <div className="acct-main"><CheckLine checks={checks} /><RowAsked />{children}</div>
      {notice}<KeepPlace /><AccountLive /><TableCards />
    </div>
  );
}
