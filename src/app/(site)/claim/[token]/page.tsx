import Link from 'next/link';
import { AuthShell, privateMeta } from '@/features/account/AuthShell';
import { Form } from '@/features/forms/Form';
import { ClaimSeen } from '@/features/sourcing/ClaimSeen';
import { api } from '@/lib/db/repo';
import { claimBusiness, removeBusiness } from '@/server/actions/sourcing';

// REQ-105: a rental business opens the link in its free account email. Claiming confirms the email and leads to a
// password; removing takes the business off Ajar for good. Nothing happens until a button is pressed (mail scanners open links).
export const metadata = privateMeta('Your free business account');
interface Peek { business: string; place: string; items: string[]; stock: number; can_claim: boolean }
export default async function Claim({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ remove?: string; done?: string }> }) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  if (sp.done === 'removed') return <AuthShell title="Done"><p>The business is removed from Ajar and we will not write again.</p></AuthShell>;
  if (sp.done === 'stays') return <AuthShell title="Done"><p>We will not send this address another invitation. The business has an Ajar account, so it stays. <Link href="/sign-in?next=/account/listings">Sign in to take its items down</Link>.</p></AuthShell>;
  const b = await api<Peek | null>('source_claim_peek', { token });
  if (!b) return <AuthShell title="This link is no longer active"><p>The link was already used, has expired, or the business was removed. <Link href="/sign-in?next=/account/leads">Sign in to see your leads</Link>, or write to us from the <Link href="/contact">contact page</Link>.</p></AuthShell>;
  if (sp.remove || !b.can_claim) return (
    <AuthShell title={`Remove ${b.business}`} lead="We take the business and its items off Ajar and never email it again.">
      <Form action={removeBusiness} submit="Remove my business" variant="ghost"><input type="hidden" name="token" value={token} /></Form>
      {b.can_claim ? <p className="small"><Link href={`/claim/${token}`}>Keep it and claim the free account instead</Link></p> : null}
    </AuthShell>
  );
  return (
    <AuthShell title={`${b.business} on Ajar`} lead={`Renters in ${b.place} can ask for your items. The account and the leads are free.`}>
      <ClaimSeen token={token} />
      <p>What renters see: {b.items.join(', ')}. {b.stock ? `We make a draft listing from each of the ${b.stock} items on your website. Only you see the drafts: check them, add photos and publish the ones you want.` : 'Add prices and photos after you sign in.'}</p>
      <Form action={claimBusiness} submit="Claim my free account"><input type="hidden" name="token" value={token} /></Form>
      <p className="small"><Link href={`/claim/${token}?remove=1`}>Remove my business from Ajar</Link></p>
    </AuthShell>
  );
}
