import Link from 'next/link';
import { redirect } from 'next/navigation';
import { safeNext } from '@almash/kit/security/safe-next.ts';
import { AuthShell, privateMeta } from '@/features/account/AuthShell';
import { Form } from '@/features/forms/Form';
import { createAccount } from '@/server/actions/auth';
import { currentAccount } from '@/server/account';

export const metadata = privateMeta('Create an account');
export default async function CreateAccount({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next, '');
  if (await currentAccount()) redirect(next || '/account');
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  return (
    <AuthShell title="Create an account" lead="Free. Rent from people nearby, list what you own, or both.">
      <Form action={createAccount} submit="Create my account" busyText="Creating" testId="create-account">
        <input type="hidden" name="next" value={next} />
        <div className="hp" aria-hidden="true"><label>Website<input type="text" name="website" tabIndex={-1} autoComplete="off" /></label></div>
        <label className="field"><span>Your name</span><input type="text" name="name" autoComplete="name" maxLength={80} required /><small>The other side sees your first name only.</small></label>
        <label className="field"><span>Email</span><input type="email" name="email" autoComplete="email" required /></label>
        <label className="field"><span>Password</span><input type="password" name="password" autoComplete="new-password" minLength={10} required /><small>At least 10 characters.</small></label>
        {siteKey ? <div className="cf-turnstile" data-sitekey={siteKey} /> : null}
        <p className="small muted">By creating an account you agree to the <Link href="/terms">terms of use</Link> and the <Link href="/privacy">privacy policy</Link>. We email you about your account and Ajar news now and then; unsubscribe with one click.</p>
      </Form>
      <p>Already have one? <Link href={`/sign-in${next ? `?next=${encodeURIComponent(next)}` : ''}`}>Sign in</Link></p>
    </AuthShell>
  );
}
