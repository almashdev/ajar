import Link from 'next/link';
import { AuthShell } from '@/features/account/AuthShell';
import { Form } from '@/features/forms/Form';
import { signInByLink } from '@/server/actions/auth';
import { brandedMeta } from '@/server/store';

// The sign-in link of an email. Opening it changes nothing (mail programs open links); the button uses it, once.
export const generateMetadata = brandedMeta('Sign in');
export default async function SignInLink({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const token = (await searchParams).token ?? '';
  return (
    <AuthShell title="Sign in" lead="Press the button to finish signing in on this device.">
      <Form action={signInByLink} submit="Sign me in" busyText="Signing in" testId="sign-in-link"><input type="hidden" name="token" value={token} /></Form>
      <p className="small"><Link href="/sign-in">Ask for a new link</Link></p>
    </AuthShell>
  );
}
