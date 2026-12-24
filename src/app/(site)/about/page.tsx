import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { Page } from '@/features/site/Page';
import { boot } from '@/server/site';

export const generateMetadata = () => pageMeta(SITE, { title: 'About Ajar and what the name means', description: 'Ajar is a marketplace to rent anything from people nearby. The name means rent in Arabic and a door left open in English.', path: '/about' });
export default async function About() {
  const b = await boot();
  return (
    <Page title="About Ajar" path="/about" lead="A marketplace where people rent what they need from people who already own it.">
      <h2>Why the name works twice</h2>
      <p><strong>In Arabic</strong>, the name comes from the root أ-ج-ر, the root of renting and hiring. <span lang="ar" dir="rtl">إيجار</span> (ījār) means rent or lease, <span lang="ar" dir="rtl">أجر</span> (ajr) means a fee or a reward, and <span lang="ar" dir="rtl">مؤجّر</span> (muʾajjir) is the person who rents something out. The name says what the marketplace does.</p>
      <p><strong>In English</strong>, a door left ajar is slightly open: an invitation in. Owners open up what they have to others, and renters find a way in without buying.</p>
      <h2>What we are building</h2>
      <p>Most homes hold things that are used a few days a year. Ajar lets the owner earn from them and lets a neighbour use them for a fair price. Listers set the price and answer every request. Renters see real prices and a pickup area before they ask.</p>
      <h2>The marketplace, not the rental shop</h2>
      <p>Ajar is the marketplace; owners rent their own items. We run the site, the payments and the rules both sides agree to. We do not own, store, deliver or insure the items, and we do not manage anyone&rsquo;s rentals.</p>
      <h2>Where we are</h2>
      <p>Ajar started in the Greater Toronto Area. Today a listing can have its pickup area anywhere in Ontario, prices are in Canadian dollars, and there are {b.categories.length} categories, from {b.categories[0]?.name.toLowerCase()} to {b.categories.at(-1)?.name.toLowerCase()}. The <Link href="/catalogue">catalogue</Link> lists what can be rented. Ajar is a brand of Almash Corp, based in Toronto.</p>
      <p>In the Greater Toronto Area, property and boat rentals are booked through Boook.ca and car rentals through CarmaCars.ca, two other Almash sites. Everywhere else, Ajar works as a normal rental marketplace for everything, including those.</p>
      <p className="row"><Link className="btn btn--primary" href="/rent">Browse rentals</Link><Link className="btn btn--ghost ghost" href="/list-your-items">List your items</Link></p>
    </Page>
  );
}
