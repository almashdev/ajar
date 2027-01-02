import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { Page } from '@/features/site/Page';
import { LeadForm } from '@/features/site/LeadForm';
import { CategoryTiles } from '@/features/site/CategoryTiles';
import { EarnCalc } from '@/features/home/EarnCalc';
import { earnItems } from '@/server/earn';
import { boot, setting } from '@/server/site';

export const generateMetadata = () => pageMeta(SITE, { title: 'List your items and earn on Ajar', description: 'Earn from the tools, cameras and gear you already own. List in minutes from your phone, set your price and approve every rental.', path: '/list-your-items' });
export default async function ListYourItems() {
  const [b, earn] = await Promise.all([boot(), earnItems()]);
  return (
    <Page title="List your items and earn" path="/list-your-items" lead="The things you use a few days a year can pay for themselves." wide>
      {earn.length ? <section className="band" aria-labelledby="earn-h"><h2 id="earn-h">What could yours earn?</h2><EarnCalc items={earn} full /></section> : null}
      <p className="row"><Link className="btn btn--primary amber" href="/account/listings/new">List an item now</Link><Link className="btn btn--ghost ghost" href="/become-a-lister">Set up your lister profile</Link></p>
      <ol className="steps" style={{ marginTop: 22 }}>
        <li><b>One page, from your phone</b>Title, three photos, a price per day and a pickup area. It saves as you type.</li>
        <li><b>You stay in charge</b>You set the price and the rules, and you say yes or no to every request.</li>
        <li><b>Private by default</b>Renters never see your phone, your email or your address before a rental is confirmed.</li>
        <li><b>Free to list</b>Ajar keeps a commission, usually {setting(b, 'lister_commission_percent', 10)} percent of the rental, only when you earn. Your listing shows your exact rate.</li>
      </ol>
      <h2>What people list</h2>
      <CategoryTiles categories={b.categories} />
      <p>A cottage, a boat, a jet ski or a driving service? <Link href="/list-your-items/stays-and-boats">See how those are listed</Link></p>
      <h2>Have questions first?</h2>
      {setting(b, 'meetings_on', false) ? <p><Link href="/book-a-call">Choose a time and we call you</Link></p> : null}
      <div className="card narrow"><LeadForm form="lister" path="/list-your-items" cta="Ask about listing" ask="What would you like to list?" /></div>
    </Page>
  );
}
