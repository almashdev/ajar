import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { Page } from '@/features/site/Page';
import { boot, setting } from '@/server/site';

export const generateMetadata = () => pageMeta(SITE, { title: 'Cancellation policy for Ajar rentals', description: 'What you get back when a rental on Ajar is cancelled: before it is confirmed, before the pickup day, late, or by the lister, and when the money returns.', path: '/cancellation-policy' });
export default async function Cancellation() {
  const b = await boot();
  const full = setting(b, 'cancel_full_refund_hours', 48), late = setting(b, 'cancel_late_refund_percent', 50);
  return (
    <Page title="Cancellation policy" path="/cancellation-policy" lead="What comes back if a rental is cancelled, in plain words.">
      <h2>Before the lister confirms</h2>
      <p>Nothing is charged until a rental is confirmed and paid. You can cancel a request at any time.</p>
      <h2>If you cancel a confirmed rental</h2>
      <ul>
        <li>{full} hours or more before the pickup day: a full refund.</li>
        <li>Later than that: {late} percent of the rental price comes back, a tip or a delivery price comes back in full, and the service fee is kept.</li>
        <li>Wallet credit you used goes back to your wallet once the card has its part.</li>
      </ul>
      <h2>If the lister cancels</h2>
      <p>You get a full refund, including the service fee.</p>
      <h2>The deposit</h2>
      <p>When you pay by card, a deposit is a hold on that card, not a charge. It is released after the item is returned and checked.</p>
      <h2>How to cancel</h2>
      <p>Open the request from your <Link href="/account">account</Link> and choose cancel. Refunds return to the card you paid with. Questions? <Link href="/contact">Contact the team</Link> or read the <Link href="/faq">questions and answers</Link>.</p>
    </Page>
  );
}
