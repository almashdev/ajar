import Link from 'next/link';
import { AuthShell } from '@/features/account/AuthShell';
import { Form } from '@/features/forms/Form';
import { confirmEmail } from '@/server/actions/auth';
import { currentAccount } from '@/server/account';
import { brandedMeta } from '@/server/store';

// The confirm link of the welcome email. Opening it changes nothing (mail programs open links); the button confirms, once.
export const generateMetadata = brandedMeta('Confirm your email');
export default async function Verify({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const token = (await searchParams).token ?? '';
  const button = <Form action={confirmEmail} submit="Confirm my email" busyText="Confirming" testId="confirm-email"><input type="hidden" name="token" value={token} /></Form>;
  // not signed in here: nobody knows yet that this is the person who made the account, so what was entered is kept only after the password
  if (token && !(await currentAccount().catch(() => null))) return (
    <AuthShell title="Confirm your email" lead="Sign in with the password you chose, then confirm. Everything you entered stays.">
      <p><Link className="btn" href={`/sign-in?next=${encodeURIComponent(`/verify-email?token=${encodeURIComponent(token)}`)}`}>Sign in and confirm</Link></p>
      <h2 className="h3">No password?</h2>
      <p className="small">Confirm without it and choose a new one. The account then starts fresh: the phone number, bank account and other details entered before are taken out.</p>
      {button}
    </AuthShell>
  );
  return (
    <AuthShell title="Confirm your email" lead="Press the button and your email address is confirmed.">
      {button}
      <p className="row"><Link className="btn btn--ghost ghost" href="/account">Open my account</Link><Link className="btn btn--ghost ghost" href="/rent">Browse rentals</Link></p>
    </AuthShell>
  );
}
