import Link from 'next/link';
import { AuthShell, privateMeta } from '@/features/account/AuthShell';
import { api, said } from '@/lib/db/repo';
import { tokenHash } from '@/server/account';

// The confirm link from the welcome email. Works once; the page says what happened in plain words.
import { brandedMeta } from '@/server/store';
export const generateMetadata = brandedMeta('Confirm your email');
export default async function Verify({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const token = (await searchParams).token ?? '';
  let ok = false, message = '';
  try { await api('token_use', { token_hash: tokenHash(token), kind: 'verify' }); ok = true; } catch (e) { message = said(e); }
  return (
    <AuthShell title={ok ? 'Your email is confirmed' : 'That link did not work'}>
      {ok ? <p className="note ok" role="status">Thank you. You can publish listings and send rent requests now.</p> : <p className="note bad" role="alert">{message} You can send a new link from your account.</p>}
      <p className="row"><Link className="btn btn--primary" href="/account">Open my account</Link><Link className="btn btn--ghost ghost" href="/rent">Browse rentals</Link></p>
    </AuthShell>
  );
}
