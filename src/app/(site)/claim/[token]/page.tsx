import Link from 'next/link';
import { AuthShell, privateMeta } from '@/features/account/AuthShell';
import { Form } from '@/features/forms/Form';
import { PHOTOS_OFF } from '@/features/sourcing/words';
import { ClaimSeen } from '@/features/sourcing/ClaimSeen';
import { api } from '@/lib/db/repo';
import { claimBusiness, removeBusiness, removePhotos } from '@/server/actions/sourcing';

// REQ-105: a rental business opens the link in its free account email. Claiming confirms the email and leads to a
// password; removing takes its photos, or the whole business, off Ajar for good. Nothing happens until a button is pressed (mail scanners open links).
export const metadata = privateMeta('Your free business account');
interface Peek { business: string; place: string; items: string[]; stock: number; can_claim: boolean; /** photos of its own website show now */ photos: boolean }
const Photos = ({ token, main }: { token: string; main?: boolean }) => <Form action={removePhotos} submit="Remove my photos" variant={main ? undefined : 'ghost'} testId="photos-off"><input type="hidden" name="token" value={token} /></Form>;
const LOADED = 'The photos on your page are loaded from your own website.';
export default async function Claim({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ remove?: string; do?: string; done?: string }> }) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  if (sp.done === 'removed') return <AuthShell title="Done"><p>The business is removed from Ajar and we will not write again.</p></AuthShell>;
  if (sp.done === 'stays') return <AuthShell title="Done"><p>We will not send this address another invitation. The business has an Ajar account, so it stays. <Link href="/sign-in?next=/account/listings">Sign in to take its items down</Link>.</p></AuthShell>;
  if (sp.done === 'photos') return <AuthShell title="Done"><p>{PHOTOS_OFF}</p></AuthShell>;
  const b = await api<Peek | null>('source_claim_peek', { token });
  if (!b) return <AuthShell title="This link is no longer active"><p>The link was already used, has expired, or the business was removed. <Link href="/sign-in?next=/account/leads">Sign in to see your leads</Link>, or write to us from the <Link href="/contact">contact page</Link>.</p></AuthShell>;
  if (sp.do === 'photos') return (
    <AuthShell title={b.photos ? `Remove the photos of ${b.business}` : 'No photos of yours are shown'} lead={b.photos ? 'We take the photos of your website off Ajar at once and never show them again. The business stays.' : `No photo of the website of ${b.business} is on Ajar.`}>
      {b.photos ? <Photos token={token} main /> : null}
      <p className="small"><Link href={`/claim/${token}`}>{b.can_claim ? 'See all choices' : 'Remove the business instead'}</Link></p>
    </AuthShell>
  );
  if (sp.remove || !b.can_claim) return (
    <AuthShell title={`Remove ${b.business}`} lead="We take the business and its items off Ajar and never email it again.">
      <Form action={removeBusiness} submit="Remove my business" variant="ghost"><input type="hidden" name="token" value={token} /></Form>
      {b.can_claim ? <p className="small"><Link href={`/claim/${token}`}>Keep it and claim the free account instead</Link></p> : null}
      {b.photos ? <p className="small"><Link href={`/claim/${token}?do=photos`}>Remove only my photos</Link></p> : null}
    </AuthShell>
  );
  return (
    <AuthShell title={`${b.business} on Ajar`} lead={`Renters in ${b.place} can ask for your items. The account and the leads are free.`}>
      <ClaimSeen token={token} />
      <p>What renters see: {b.items.join(', ')}. {b.stock ? `We make a draft listing from each of the ${b.stock} items on your website. Only you see the drafts: check them, add photos and publish the ones you want.` : 'Add prices and photos after you sign in.'}</p>
      <Form action={claimBusiness} submit="Claim my free account"><input type="hidden" name="token" value={token} /></Form>
      {b.photos ? <><h2 className="h3">Or keep the page without your photos</h2><p>{LOADED} We take them off at once.</p><Photos token={token} /></> : null}
      <h2 className="h3">Or leave Ajar</h2><p>We take the business and its items off and never write again.</p>
      <p><Link className="btn btn--ghost ghost" href={`/claim/${token}?remove=1`}>Remove my business</Link></p>
    </AuthShell>
  );
}
