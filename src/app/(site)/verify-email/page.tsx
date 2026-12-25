import Link from 'next/link';
import { AuthShell } from '@/features/account/AuthShell';
import { Form } from '@/features/forms/Form';
import { confirmEmail } from '@/server/actions/auth';
import { brandedMeta } from '@/server/store';

// The confirm link of the welcome email. Opening it changes nothing (mail programs open links); the button confirms, once.
export const generateMetadata = brandedMeta('Confirm your email');
export default async function Verify({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const token = (await searchParams).token ?? '';
  return (
    <AuthShell title="Confirm your email" lead="Press the button and your email address is confirmed.">
      <Form action={confirmEmail} submit="Confirm my email" busyText="Confirming" testId="confirm-email"><input type="hidden" name="token" value={token} /></Form>
      <p className="row"><Link className="btn btn--ghost ghost" href="/account">Open my account</Link><Link className="btn btn--ghost ghost" href="/rent">Browse rentals</Link></p>
    </AuthShell>
  );
}
