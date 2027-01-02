import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { Page } from '@/features/site/Page';
import { runBy } from '@/server/legal';

export const generateMetadata = () => pageMeta(SITE, { title: 'Ajar terms of use', description: 'The terms for using Ajar as a renter or a lister: Ajar is the marketplace, owners rent their own items. Accounts, listings, fees and payments.', path: '/terms' });
export default async function Terms() {
  const owner = await runBy();
  return (
    <Page title="Terms of use" path="/terms" lead="Last updated November 15, 2026. These terms apply to everyone who uses Ajar, as a renter, a lister or a visitor.">
      <h2>1. Who we are</h2><p>Ajar (ajar.rent) is run by {owner}.</p>
      <h2>2. Ajar is the marketplace; owners rent their own items</h2>
      <p>Ajar is an online marketplace. It lets people who own items (listers) offer them for rent and lets renters find and book them. Ajar is not a party to any rental. Each rental is a contract between the renter and the lister alone.</p>
      <ul>
        <li>Ajar does not own, rent out, store, inspect, clean, repair, deliver or insure any item listed on it.</li>
        <li>Ajar does not manage anyone&rsquo;s rentals. Listers decide what they list, the price, the rules, who they rent to and how the item is handed over and returned.</li>
        <li>Ajar does not promise that an item is safe, legal, fit for a purpose or as described. The lister is responsible for that.</li>
        <li>Ajar provides the website and apps, payment processing through its payment processor, messaging, the rental terms both sides sign, reviews, and help from our team when something goes wrong.</li>
        <li>No item on Ajar is covered by insurance from Ajar. If you need insurance for an item or a use, arrange it yourself.</li>
      </ul>
      <p>The same applies to a lister&rsquo;s own store on Ajar (a store page on its own address or domain): the store belongs to the lister, Ajar only provides the software and the payments.</p>
      <h2>3. Accounts</h2><p>You must be 18 or older and give a real name and a working email. Keep your password to yourself. One person may be both a renter and a lister. We may suspend an account that breaks these terms or puts others at risk.</p>
      <h2>4. Listings</h2><p>List only items you own or have the right to rent out, that are safe, legal and as described. Photos must show the real item. No contact details in titles, descriptions or messages. We may review, decline or remove a listing. Sponsored places in search (featured and promoted listings) are paid for by the lister and are always marked as sponsored.</p>
      <h2>5. Rent requests and rentals</h2><p>A rent request is an ask, not a booking. The lister may accept, decline, ask a question or send an offer. A rental is booked when the renter signs the rental terms and pays on Ajar; some listings can be booked at once. The quote shows the rental price, the service fee, any tax and the deposit hold before anything is paid.</p>
      <h2>6. Fees, payments, deposits and payouts</h2><p>Ajar charges fees on both sides of a rental: the renter pays a service fee on top of the rental price, and the lister pays a commission out of the rental price. The rates depend on the item&rsquo;s category and are shown before anything is paid: the renter sees the service fee in the quote, the lister sees their commission on the listing, every rental and every statement. Listers may also pay for optional extras: featured or promoted placement, and a store plan. Each shows its price before it is bought.</p>
      <p>Renters pay Ajar, by Interac e-Transfer or by card, whichever the payment page of their rental offers; paying or arranging payment outside Ajar is not allowed. Ajar collects the payment for the lister, keeps its fees and pays the rest to the lister&rsquo;s balance, which the lister withdraws once their identity is verified. When the renter pays by card, a refundable deposit may be held on that card from the day of pickup; it is a hold, not a charge. It is released after the return, or partly kept for damage or a late or missing return after our team reviews what both sides send. Cancellations and refunds follow the rental terms shown in the quote.</p>
      <h2>7. Conduct</h2><p>Be honest and respectful. Do not use Ajar to arrange rentals off the platform, to collect other people's details or to list forbidden items: weapons, ammunition, explosives, fireworks, drugs, tobacco, vapes, stolen or counterfeit goods, false documents, sexual services and anything illegal to own or rent out. You may block another member; you then get no requests or messages from each other.</p>
      <h2>8. Responsibility</h2><p>Renters are responsible for the item while they have it and must return it on time in the same condition. Listers are responsible for the item being theirs to rent, safe and as described, and for any licence, permit, tax or insurance their renting needs. To the extent the law allows, Ajar is not liable for the items, for the acts of renters or listers, or for any loss that comes from a rental between them; where the law does not allow that limit, Ajar&rsquo;s liability is limited to the fees Ajar kept on the rental concerned.</p>
      <h2>9. Disagreements</h2><p>Renters and listers settle disagreements about a rental between themselves first, through the rental messages. Our team can help and decides deposit claims as the rental terms describe. These terms are governed by the laws of Ontario and of Canada that apply there.</p>
      <h2>10. Changes</h2><p>We will post changes here and, for important ones, email account holders.</p>
      <p>See also the <Link href="/privacy">privacy policy</Link>. Questions: <Link href="/contact">contact the team</Link>.</p>
    </Page>
  );
}
