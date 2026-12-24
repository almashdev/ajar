import Link from 'next/link';
import { AppleRelayNote } from '@almash/kit/forms/relay-note';
import { redirect } from 'next/navigation';
import { safeNext } from '@almash/kit/src/security/safe-next.ts';
import { AuthShell, privateMeta } from '@/features/account/AuthShell';
import { Form } from '@/features/forms/Form';
import { signIn, sendLink } from '@/server/actions/auth';
import { currentAccount } from '@/server/account';

import { brandedMeta } from '@/server/store';
export const generateMetadata = brandedMeta('Sign in');
export default async function SignIn({ searchParams }: { searchParams: Promise<{ next?: string; e?: string }> }) {
  const sp = await searchParams;
  const next = safeNext(sp.next, '/account');
  if (await currentAccount().catch(() => null)) redirect(next);
  return (
    <AuthShell title="Sign in" lead="For renters and listers. One account does both.">
      {sp.e === 'link' ? <p className="note bad" role="alert">That sign-in link has expired or was already used. Ask for a new one below.</p> : null}
      <Form action={signIn} submit="Sign in" busyText="Signing in" testId="sign-in">
        <input type="hidden" name="next" value={next} />
        <label className="field"><span>Email</span><input type="email" name="email" autoComplete="email" required /></label>
        <label className="field"><span>Password</span><input type="password" name="password" autoComplete="current-password" required /></label>
      </Form>
      <p className="small"><Link href="/reset-password">Forgot your password?</Link></p>
      <details><summary>Email me a sign-in link instead</summary>
        <Form action={sendLink} submit="Email me a link" variant="ghost"><input type="hidden" name="kind" value="link" /><label className="field"><span>Email</span><input id="si-link-email" type="email" name="email" autoComplete="email" required /></label><AppleRelayNote inputId="si-link-email" /></Form>
      </details>
      <p>New here? <Link href={`/create-account?next=${encodeURIComponent(next)}`}>Create an account</Link></p>
    </AuthShell>
  );
}
