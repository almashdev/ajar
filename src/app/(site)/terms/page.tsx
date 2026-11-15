import Link from 'next/link';
import { pageMeta } from '@almash/kit/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { Page } from '@/features/site/Page';

export const generateMetadata = () => pageMeta(SITE, { title: 'Ajar terms of use', description: 'The terms for using Ajar as a renter or a lister: accounts, listings, rent requests, conduct, fees and how disagreements are handled.', path: '/terms' });
export default function Terms() {
  return (
    <Page title="Terms of use" path="/terms" lead="Last updated November 15, 2026. These terms apply to everyone who uses Ajar, as a renter, a lister or a visitor.">
      <h2>1. Who we are</h2><p>Ajar (ajar.rent) is run by Almash Corp, Toronto, Ontario, Canada. Ajar is a marketplace: listers offer their own items and renters ask to rent them. Ajar is not the owner of the items.</p>
      <h2>2. Accounts</h2><p>You must be 18 or older and give a real name and a working email. Keep your password to yourself. One person may be both a renter and a lister. We may suspend an account that breaks these terms or puts others at risk.</p>
      <h2>3. Listings</h2><p>List only items you own or have the right to rent out, that are safe, legal and as described. Photos must show the real item. No contact details in titles, descriptions or messages. We may review, decline or remove a listing.</p>
      <h2>4. Rent requests and rentals</h2><p>A rent request is an ask, not a booking. The lister may accept, decline, ask a question or send an offer. A rental is booked when the renter accepts the quote and pays it on Ajar; some listings can be booked at once. The quote shows the rental price, the service fee, any tax and the deposit hold before anything is paid.</p>
      <h2>5. Payments, deposits and payouts</h2><p>Renters pay on Ajar by card; paying or arranging payment outside Ajar is not allowed. A refundable deposit may be held on the renter&rsquo;s card from the day of pickup; it is a hold, not a charge, and it is released after the item is returned as rented, or partly kept for damage or a late or missing return after our team reviews it. Ajar keeps the commission for the item&rsquo;s category and pays the rest to the lister&rsquo;s balance, which the lister withdraws through our payment processor once their identity is verified. Cancellations and refunds follow the terms shown in the quote.</p>
      <h2>6. Conduct</h2><p>Be honest and respectful. Do not use Ajar to arrange rentals off the platform, to collect other people's details or to list prohibited items.</p>
      <h2>7. Responsibility</h2><p>Renters are responsible for the item while they have it and must return it on time in the same condition. Listers are responsible for the item being safe and as described. To the extent the law allows, Ajar is not liable for the acts of renters or listers.</p>
      <h2>8. Disagreements</h2><p>Tell our team first; most things are settled quickly. These terms are governed by the laws of Ontario and of Canada that apply there.</p>
      <h2>9. Changes</h2><p>We will post changes here and, for important ones, email account holders.</p>
      <p>See also the <Link href="/privacy">privacy policy</Link>. Questions: <Link href="/contact">contact the team</Link>.</p>
    </Page>
  );
}
