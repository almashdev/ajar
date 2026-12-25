import Link from 'next/link';
import { AppleRelayNote } from '@almash/kit/forms/relay-note';
import { redirect } from 'next/navigation';
import { safeNext } from '@almash/kit/src/security/safe-next.ts';
import { AuthShell } from '@/features/account/AuthShell';
import { brandName, brandedMeta } from '@/server/store';
import { Form } from '@/features/forms/Form';
import { createAccount } from '@/server/actions/auth';
import { currentAccount } from '@/server/account';
import { Turnstile } from '@/features/forms/Turnstile';

export const generateMetadata = brandedMeta('Create an account');
export default async function CreateAccount({ searchParams }: { searchParams: Promise<{ next?: string; ref?: string }> }) {
  const sp = await searchParams, next = safeNext(sp.next, '');
  const ref = /^[A-Za-z0-9]{8}$/.test(sp.ref ?? '') ? sp.ref! : ''; // a friend's link (My discounts)
  if (await currentAccount().catch(() => null)) redirect(next || '/account');
  const brand = await brandName();
  return (
    <AuthShell title="Create an account" lead={brand === 'Ajar' ? 'Free. Rent from people nearby, list what you own, or both.' : `Free. Book and manage your rentals with ${brand}.`}>
      <Form action={createAccount} submit="Create my account" busyText="Creating" testId="create-account" capture="signup" about={next.split('?')[0] || undefined}>
        <input type="hidden" name="next" value={next} />{ref ? <input type="hidden" name="ref" value={ref} /> : null}
        <div className="hp" aria-hidden="true"><label>Website<input type="text" name="website" tabIndex={-1} autoComplete="off" /></label></div>
        <label className="field"><span>Your name</span><input type="text" name="name" autoComplete="name" maxLength={80} required /><small>The other side sees your first name only.</small></label>
        <label className="field"><span>Email</span><input id="ca-email" type="email" name="email" autoComplete="email" required /></label><AppleRelayNote inputId="ca-email" />
        <label className="field"><span>Password</span><input type="password" name="password" autoComplete="new-password" minLength={10} required /><small>At least 10 characters.</small></label>
        <Turnstile />
        <p className="small muted">By creating an account you agree to the <Link href="/terms">terms of use</Link> and the <Link href="/privacy">privacy policy</Link>. {brand === 'Ajar' ? 'We email you about your account and Ajar news now and then; unsubscribe with one click.' : 'We email you about your account and your rentals.'}</p>
      </Form>
      <p>Already have one? <Link href={`/sign-in${next ? `?next=${encodeURIComponent(next)}` : ''}`}>Sign in</Link></p>
    </AuthShell>
  );
}
