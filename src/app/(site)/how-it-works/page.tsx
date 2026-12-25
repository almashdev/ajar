import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { Page } from '@/features/site/Page';
import { HowSteps } from '@/features/home/HowSteps';
import { boot, setting } from '@/server/site';

export const generateMetadata = () => pageMeta(SITE, { title: 'How Ajar works for renters and listers', description: 'How to rent an item on Ajar and how to list your own: requests, answers, fees, pickup and what stays private, step by step.', path: '/how-it-works' });
export default async function How() {
  const b = await boot();
  const hours = setting(b, 'request_expiry_hours', 48);
  return (
    <Page title="How Ajar works" path="/how-it-works" lead="Two sides, one simple flow. Nothing is charged for listing or for sending a request.">
      <h2>If you want to rent</h2>
      <HowSteps />
      <ol className="steps">
        <li><b>Search</b>Browse by category or area. Each listing shows photos, the price per day, the condition and the pickup area.</li>
        <li><b>Send a rent request</b>Choose your first and last day and add a short message. You need a free account.</li>
        <li><b>Wait for the answer</b>The lister accepts, declines or asks a question. If {hours} hours pass, our team follows up for you.</li>
        <li><b>Confirm and pick up</b>When the lister says yes, you sign the rental terms and pay on one page. Then you get the pickup details from the lister.</li>
      </ol>
      <h2>If you want to list</h2>
      <ol className="steps">
        <li><b>Make an account</b>Confirm your email, then tell us a little about you as a lister.</li>
        <li><b>Add your item</b>One page: title, photos, price, rules and a pickup area. It saves as you type.</li>
        <li><b>Go live</b>Listings that pass the checks publish by themselves. New listers get a quick review first.</li>
        <li><b>Answer requests</b>Accept, decline or ask a question from the email or your account.</li>
      </ol>
      <h2>What it costs</h2>
      <p>Listing is free. When a rental is paid, the renter pays a service fee of {setting(b, 'renter_fee_percent', 10)} percent of the rental, and the lister keeps the rental price less a commission of {setting(b, 'lister_commission_percent', 10)} percent. These are the usual rates; some categories differ, and the quote always shows the exact amounts before anything is paid.</p>
      <h2>What stays private</h2>
      <p>Neither side sees the other's phone number or email. Messages go through the request page and anything that looks like contact details is hidden. The exact pickup address is shared only for a confirmed rental. Read more on <Link href="/trust-and-safety">trust and safety</Link>.</p>
      <p className="row"><Link className="btn btn--primary" href="/rent">Browse rentals</Link><Link className="btn btn--ghost ghost" href="/list-your-items">List your items</Link></p>
    </Page>
  );
}
