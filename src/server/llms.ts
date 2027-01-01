import 'server-only';
import type { EntityFacts } from '@almash/kit/src/seo/llms.ts';
import { answerLinks } from '@almash/kit/src/answers/index.ts';
import { answers } from '@/server/answers';
import { SITE, TAGLINE } from '@/lib/site-seo';
import { todayIso } from '@/lib/dates';
import { boot, contentList, setting } from '@/server/site';

/** What AI answer engines read about Ajar: /llms.txt (the short map) and /llms-full.txt (the facts and answers). From the live settings. */
export async function llmsFacts(): Promise<EntityFacts> {
  const [b, posts, all] = await Promise.all([boot(), contentList('post').catch(() => []), answers()]);
  return {
    name: 'Ajar', url: SITE.origin, tagline: TAGLINE,
    summary: 'Ajar is a peer-to-peer marketplace to rent anything from people nearby. It started in the Greater Toronto Area and takes listings with a pickup area anywhere in Ontario. Listers list items they own; renters send rent requests with dates; the lister answers, and the renter signs the rental terms and pays by card on one page to book. Ajar is the marketplace only: owners rent their own items, and Ajar does not own, manage, store, deliver or insure them.',
    serviceArea: 'Ontario, Canada, most of all the Greater Toronto Area', updated: todayIso(),
    sections: [
      answerLinks(all),
      { title: 'Rent', links: [{ name: 'Browse rentals', path: '/rent' }, { name: 'Pick a kind, we pick the item', path: '/pick' }, { name: 'Stays, boats, jet skis and chauffeurs', path: '/stays-boats-chauffeurs', note: 'posted here or on Boook.ca' }, { name: 'Rental shops', path: '/shops', note: 'rental shops by town and kind, from open data' }, { name: 'Search on a map', path: '/search' }, { name: 'Catalogue', path: '/catalogue', note: 'every kind of thing that can be rented, each with an estimated day price, a rent or buy comparison and how renting it works' }, { name: 'Places', path: '/where', note: 'what is listed near a city or neighbourhood' }, { name: 'Buy from listers', path: '/buy' }, ...b.categories.map((c) => ({ name: `${c.name} rentals`, path: `/rent/${c.id}`, note: c.examples }))] },
      { title: 'List', links: [{ name: 'List your items', path: '/list-your-items' }, { name: 'Earnings calculator, for example for a pressure washer', path: '/earn/pressure-washer' }, { name: 'How Ajar works', path: '/how-it-works' }] },
      { title: 'About', links: [{ name: 'Cars for rent in the GTA (booked through CarmaCars.ca)', path: '/cars-for-rent' }, { name: 'About Ajar', path: '/about' }, { name: 'Trust and safety', path: '/trust-and-safety' }, { name: 'Questions and answers', path: '/faq' }, { name: 'Member guide', path: '/guide' }, { name: 'The Ajar blog', path: '/blog', note: 'tips for renters and listers' }, ...posts.slice(0, 20).map((p) => ({ name: p.title, path: p.path })), { name: 'Notes', path: '/notes', note: 'how Ajar works, from the people who run it' }, { name: 'Cancellation policy', path: '/cancellation-policy' }, { name: 'Compare rentals', path: '/compare' }, { name: 'Careers', path: '/careers' }, { name: 'Contact', path: '/contact' }, { name: 'Terms', path: '/terms' }, { name: 'Privacy', path: '/privacy' }] }
    ],
    facts: [['Currency', 'CAD'], ['Renter service fee', `usually ${setting(b, 'renter_fee_percent', 10)} percent of the rental; shown in every quote`], ['Lister commission', `usually ${setting(b, 'lister_commission_percent', 10)} percent of the rental`], ['Cost to list', 'Free'], ['Cost to send a rent request', 'Free'], ['Full refund when the renter cancels', `${setting(b, 'cancel_full_refund_hours', 48)} hours or more before the pickup day`]]
  };
}
