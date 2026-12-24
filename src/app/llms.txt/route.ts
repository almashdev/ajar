import { llmsTxt } from '@almash/kit/src/seo/llms.ts';
import { SITE, TAGLINE } from '@/lib/site-seo';
import { boot, setting } from '@/server/site';
import { todayIso } from '@/lib/dates';

export const dynamic = 'force-dynamic';
export async function GET() {
  const b = await boot();
  const body = llmsTxt({
    name: 'Ajar', url: SITE.origin, tagline: TAGLINE,
    summary: 'Ajar is a peer-to-peer marketplace to rent anything from people nearby, starting in the Greater Toronto Area. Listers list items they own; renters send rent requests with dates; the lister answers, and the renter signs the rental terms and pays by card on one page to book. Ajar is the marketplace only: owners rent their own items, and Ajar does not own, manage, store, deliver or insure them.',
    serviceArea: 'Greater Toronto Area and Ontario, Canada', updated: todayIso(),
    sections: [
      { title: 'Rent', links: [{ name: 'Browse rentals', path: '/rent' }, { name: 'Rental shops', path: '/shops', note: 'Rental shops in the Greater Toronto Area by town and kind, from open data' }, { name: 'Search on a map', path: '/search' }, ...b.categories.map((c) => ({ name: `${c.name} rentals`, path: `/rent/${c.id}`, note: c.examples }))] },
      { title: 'List', links: [{ name: 'List your items', path: '/list-your-items' }, { name: 'How Ajar works', path: '/how-it-works' }] },
      { title: 'About', links: [{ name: 'Cars for rent in the GTA (booked through CarmaCars.ca)', path: '/cars-for-rent' }, { name: 'About Ajar', path: '/about' }, { name: 'Trust and safety', path: '/trust-and-safety' }, { name: 'Questions and answers', path: '/faq' }, { name: 'Member guide', path: '/guide' }, { name: 'The Ajar blog', path: '/blog' }, { name: 'Contact', path: '/contact' }, { name: 'Terms', path: '/terms' }, { name: 'Privacy', path: '/privacy' }] }
    ],
    facts: [['Currency', 'CAD'], ['Renter service fee', `usually ${setting(b, 'renter_fee_percent', 10)} percent of the rental; shown in every quote`], ['Lister commission', `usually ${setting(b, 'lister_commission_percent', 10)} percent of the rental`], ['Cost to list', 'Free'], ['Cost to send a rent request', 'Free'], ['Full refund when the renter cancels', `${setting(b, 'cancel_full_refund_hours', 48)} hours or more before the pickup day`]]
  });
  return new Response(body, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
}
