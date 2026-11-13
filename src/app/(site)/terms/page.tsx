import Link from 'next/link';
import { pageMeta } from '@almash/kit/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { Page } from '@/features/site/Page';

export const generateMetadata = () => pageMeta(SITE, { title: 'Ajar terms of use', description: 'The terms for using Ajar as a renter or a lister: accounts, listings, rent requests, conduct, fees and how disagreements are handled.', path: '/terms' });
export default function Terms() {
  return (
    <Page title="Terms of use" path="/terms" lead="Last updated November 13, 2026. These are the launch terms; the rental terms for paid rentals are added when payments open.">
      <h2>1. Who we are</h2><p>Ajar (ajar.rent) is run by Almash Corp, Toronto, Ontario, Canada. Ajar is a marketplace: listers offer their own items and renters ask to rent them. Ajar is not the owner of the items.</p>
      <h2>2. Accounts</h2><p>You must be 18 or older and give a real name and a working email. Keep your password to yourself. One person may be both a renter and a lister. We may suspend an account that breaks these terms or puts others at risk.</p>
      <h2>3. Listings</h2><p>List only items you own or have the right to rent out, that are safe, legal and as described. Photos must show the real item. No contact details in titles, descriptions or messages. We may review, decline or remove a listing.</p>
      <h2>4. Rent requests</h2><p>A rent request is an ask, not a booking. The lister may accept, decline or ask a question. A rental is confirmed only when our team confirms it with both sides.</p>
      <h2>5. Fees</h2><p>Listing and sending requests are free. The service fee and the commission that apply to a paid rental are shown on the site and before you pay.</p>
      <h2>6. Conduct</h2><p>Be honest and respectful. Do not use Ajar to arrange rentals off the platform, to collect other people's details or to list prohibited items.</p>
      <h2>7. Responsibility</h2><p>Renters are responsible for the item while they have it and must return it on time in the same condition. Listers are responsible for the item being safe and as described. To the extent the law allows, Ajar is not liable for the acts of renters or listers.</p>
      <h2>8. Disagreements</h2><p>Tell our team first; most things are settled quickly. These terms are governed by the laws of Ontario and of Canada that apply there.</p>
      <h2>9. Changes</h2><p>We will post changes here and, for important ones, email account holders.</p>
      <p>See also the <Link href="/privacy">privacy policy</Link>. Questions: <Link href="/contact">contact the team</Link>.</p>
    </Page>
  );
}
