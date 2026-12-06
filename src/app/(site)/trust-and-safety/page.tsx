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
      <h2>Private contact details</h2>
      <p>Renters and listers never see each other's phone number or email. Messages go through the request page, and contact details typed into a message or a listing are hidden.</p>
      <h2>Payments and deposit holds on Ajar</h2>
      <p>Renters pay on Ajar by card, and a deposit hold can be placed on the card for the rental. Listers are paid out through our payment processor after the rental closes.</p>
      <h2>Who you rent from</h2>
      <p>Ajar is the marketplace; owners rent their own items. Each rental is between the renter and the lister: the lister owns the item, sets the price and rules, and hands it over. Ajar does not own, store, inspect, deliver or insure the items listed.</p>
      <h2>A team that helps both sides</h2>
      <p>Our Trust and Safety team helps with questions about pickups, returns, damage and disagreements, and decides deposit claims under the <Link href="/terms">terms of use</Link>. Our Support team helps with requests, accounts, listings and payments. Call or text and a person answers.</p>
      <h2>What comes next</h2>
      <p>ID checks, handover photos, claims and two-way reviews are being built now. This page will say so when each one is live.</p>
      <p><Link className="btn btn--ghost ghost" href="/contact">Report a problem to the team</Link></p>
    </Page>
  );
}
