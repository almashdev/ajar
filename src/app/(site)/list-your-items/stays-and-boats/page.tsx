import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { Page } from '@/features/site/Page';
import { LeadForm } from '@/features/site/LeadForm';
import { boot, setting } from '@/server/site';

// The supply page for what is booked by the night, the hour or the trip (docs/seo/keywords.md, gap 7).
const PATH = '/list-your-items/stays-and-boats';
export const generateMetadata = () => pageMeta(SITE, { title: 'List your cottage, boat or jet ski', description: 'Rent out your cottage, boat, jet ski or driving service on Ajar. Listing is free, you set the price and the rules, and you approve every request.', path: PATH });
export default async function ListStaysAndBoats() {
  const b = await boot();
  return (
    <Page title="List your cottage, boat, jet ski or driving service" path={PATH} lead="People look for these beside everything else on Ajar. Yours can be there too.">
      <p className="row"><Link className="btn btn--primary amber" href="/account/listings/new">List it now</Link><Link className="btn btn--ghost ghost" href="/stays-boats-chauffeurs">See what is there today</Link></p>
      <h2>What you can list</h2>
      <ul>
        <li><b>A cottage, cabin or room.</b> Say how many guests it sleeps, how many bedrooms it has and what is close by. <Link href="/rent/stays">Small stays</Link></li>
        <li><b>A boat or a jet ski.</b> Say its length, how many people it takes, and if a captain comes with it. <Link href="/rent/boats-watercraft">Boats and watercraft</Link></li>
        <li><b>A driving service.</b> Say the car, the seats and the towns you drive to. <Link href="/rent/chauffeur">Chauffeurs</Link></li>
      </ul>
      <h2>How it works</h2>
      <ol className="steps">
        <li><b>One page, from your phone</b>A title, your photos, a price and the area. It saves as you type.</li>
        <li><b>You say yes or no</b>Every request waits for you. Block the days you keep for yourself.</li>
        <li><b>Private by default</b>Renters never see your phone, your email or the address before a rental is confirmed.</li>
        <li><b>Free to list</b>Ajar keeps a commission, usually {setting(b, 'lister_commission_percent', 10)} percent of the rental, only when you earn.</li>
      </ol>
      <h2>Before you list</h2>
      <p>Your town may ask for a licence to rent out a home for short stays, and boats and driving services have rules and insurance of their own. Check yours first: you are responsible for them.</p>
      <h2>Have questions first?</h2>
      <div className="card narrow"><LeadForm form="lister" path={PATH} cta="Ask about listing" ask="What would you like to list?" /></div>
    </Page>
  );
}
