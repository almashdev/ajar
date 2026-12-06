import Link from 'next/link';
import { AuthShell, privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { validUnsub } from '@/server/unsub';

// Opening the link from an email unsubscribes at once (one click), for Ajar only.
export const metadata = privateMeta('Unsubscribe');
export default async function Unsubscribe({ searchParams }: { searchParams: Promise<{ e?: string; t?: string }> }) {
  const sp = await searchParams;
  const ok = validUnsub(sp.e, sp.t);
  if (ok) await api('unsubscribe', { email: sp.e });
  return (
    <AuthShell title={ok ? 'You are unsubscribed' : 'This link is not valid'}>
      {ok ? <p className="note ok" role="status">We will not send Ajar news or offers to {sp.e}. Emails about your account or a rental still arrive.</p> : <p className="note bad" role="alert">Open the unsubscribe link from the email again, or change this in your account.</p>}
      <p><Link className="btn btn--ghost ghost" href="/">Back to Ajar</Link></p>
    </AuthShell>
  );
}
