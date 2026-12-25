import Link from 'next/link';
import { AuthShell } from '@/features/account/AuthShell';
import { Form } from '@/features/forms/Form';
import { currentAccount } from '@/server/account';
import { confirmEmail } from '@/server/actions/auth';

// The confirm link from the welcome email. Opening the page changes nothing: the button confirms the address, once.
import { brandedMeta } from '@/server/store';
export const generateMetadata = brandedMeta('Confirm your email');
export default async function Verify({ searchParams }: { searchParams: Promise<{ token?: string; done?: string }> }) {
  const sp = await searchParams, token = typeof sp.token === 'string' ? sp.token : '';
  const me = await currentAccount().catch(() => null);
  if (sp.done) return (
    <AuthShell title="Your email is confirmed">
      <p className="note ok" role="status">Thank you. You can publish listings and send rent requests now.</p>
      <p className="row">{me ? <Link className="btn btn--primary" href="/account">Open my account</Link> : <Link className="btn btn--primary" href="/sign-in">Sign in</Link>}<Link className="btn btn--ghost ghost" href="/rent">Browse rentals</Link></p>
    </AuthShell>
  );
  if (!token) return (
    <AuthShell title="Confirm your email">
      <p className="note bad" role="alert">This link is not complete. Open it from the email again, or send a new one from your account.</p>
      <p className="row"><Link className="btn btn--primary" href="/account">Open my account</Link></p>
    </AuthShell>
  );
  return (
    <AuthShell title="Confirm your email" lead="Press the button to confirm that this email address is yours.">
      <Form action={confirmEmail} submit="Confirm my email" busyText="Confirming" testId="confirm-email"><input type="hidden" name="token" value={token} /></Form>
      {me ? null : <p className="small">You choose a password next and fill in your profile. Made the account yourself? <Link href={`/sign-in?next=${encodeURIComponent(`/verify-email?token=${encodeURIComponent(token)}`)}`}>Sign in first</Link> and everything you filled in stays.</p>}
    </AuthShell>
  );
}
