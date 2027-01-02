import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { Page } from '@/features/site/Page';

export const generateMetadata = () => pageMeta(SITE, { title: 'Trust and safety on Ajar', description: 'How Ajar protects renters and listers: confirmed emails, reviewed lister profiles, private contact details and a team that steps in.', path: '/trust-and-safety' });
export default function Trust() {
  return (
    <Page title="Trust and safety" path="/trust-and-safety" lead="Renting from a person should feel as safe as renting from a store. This is what is in place today.">
      <h2>Confirmed people</h2>
      <p>Every account confirms its email before it can publish a listing. New lister profiles are reviewed by our team before their first listing goes live.</p>
      <h2>Checked listings</h2>
      <p>Each listing goes through automatic checks when it is sent in: it needs real photos, a clear title and description and a sensible price. Anything unusual goes to a person on our team.</p>
      <h2>What nobody may list</h2>
      <p>Weapons, ammunition, explosives, fireworks, drugs, tobacco, vapes, stolen or counterfeit goods, false documents, sexual services and anything illegal. A listing with such a title is refused with the reason.</p>
      <h2>Block a member</h2>
      <p>You can block somebody on the page of a rent request, a listing or a shop. You get no requests or messages from each other, and they are not told. Undo it under My privacy.</p>
      <h2>Private contact details</h2>
      <p>Renters and listers never see each other's phone number or email. Messages go through the request page, and contact details typed into a message or a listing are hidden.</p>
      <h2>Payments and deposit holds on Ajar</h2>
      <p>Renters pay Ajar, never the lister: by Interac e-Transfer or by card, whichever the payment page offers. With a card, a deposit hold can be placed on it for the rental. Our team pays listers after the rental closes.</p>
      <h2>Who you rent from</h2>
      <p>Ajar is the marketplace; owners rent their own items. Each rental is between the renter and the lister: the lister owns the item, sets the price and rules, and hands it over. Ajar does not own, store, inspect, deliver or insure the items listed.</p>
      <h2>A team that helps both sides</h2>
      <p>Our Trust and Safety team helps with questions about pickups, returns, damage and disagreements, and decides deposit claims under the <Link href="/terms">terms of use</Link>. Our Support team helps with requests, accounts, listings and payments. Call or text and a person answers.</p>
      <h2>ID checks</h2>
      <p>A renter verifies their ID once before paying for a rental. Our team checks it, the lister never sees it, and the images are deleted for good 90 days after the check.</p>
      <h2>Pickup and return photos</h2>
      <p>Both sides tick the same checklist and take photos at pickup and at return, so the condition of the item is on record.</p>
      <h2>Claims and reviews</h2>
      <p>If something comes back damaged, the lister opens a claim with photos and the deposit hold waits until our team decides it. After a rental, the renter and the lister review each other.</p>
      <p><Link className="btn btn--ghost ghost" href="/contact">Report a problem to the team</Link></p>
    </Page>
  );
}
