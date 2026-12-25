import '@almash/kit/claim/claim.css';
import Link from 'next/link';
import { AuthShell, privateMeta } from '@/features/account/AuthShell';
import { Steps } from '@/features/claim/Claim';
import { claimCookie, claimSteps } from '@/server/claim';

// The steps after the link: details, a password, the terms. The cookie of the link opens them; the database knows which is next.
export const metadata = privateMeta('Open your business account');
export const dynamic = 'force-dynamic';
export default async function ClaimSetup() {
  const s = await claimSteps(await claimCookie());
  if (!s) return <AuthShell title="These steps are closed"><p>Open the link in our email again: what you filled in is saved. If the account is open already, <Link href="/sign-in?next=/account/leads">sign in</Link>.</p></AuthShell>;
  return <AuthShell title={s.business} lead={`${s.place ?? ''}. Your free business account on Ajar.`}><Steps state={s} /></AuthShell>;
}
