// Words for the programmatic pages. Every sentence is built from a value on the page (a price, a count, a use) and a
// missing value drops its sentence; nothing is filler. Titles and descriptions are kept inside the kit's length limits.
import { count, money } from '../../lib/format.ts';
import type { Words } from './words.ts';
export const clip = (s: string, n: number): string => (s.length <= n ? s : `${s.slice(0, n - 1).replace(/[\s,;:(-]+\S*$/, '').trimEnd()}`);
export const fitTitle = (s: string): string => clip(s, 52);
/** The first wording that fits whole, so a long place name is not cut off the end; the longest one clipped when none fits. */
export const pickTitle = (all: readonly string[]): string => all.find((s) => s.length <= 52) ?? clip(all.at(-1)!, 52);
/** A description between 70 and 158 characters: the lead, then as many extras as fit. */
export function fitDescription(lead: string, extras: string[]): string {
  let d = lead;
  for (const e of extras) if (`${d} ${e}`.length <= 158) d = `${d} ${e}`;
  if (d.length < 70) d = `${d} Compare prices, see how renting works on Ajar and list yours.`;
  return clip(d, 158);
}
/** What the figures on an item page are: where the rental price and the new price come from, in two plain sentences. */
export const basisText = (rent: string | null | undefined, buy?: string | null): string => `Rental price: ${rent || 'Ajar estimate'}.${buy ? ` New price: ${buy}.` : ''}`;
/** The first sentence of an item page: the answer to "what does it cost to rent one". */
export function itemAnswer(o: { w: Words; dayCents: number | null; weekCents?: number | null; buyCents: number | null; breakEven: number | null; count: number; /** items of rental shops found for this name */ shops?: number; minCents: number | null; where: string; category: string }): string {
  const live = o.count ? `${o.count} ${o.category} ${o.count === 1 ? 'listing is' : 'listings are'} live ${o.where}, from ${money(o.minCents)} a day.` : o.shops ? `${count(o.shops)} from rental shops ${o.shops === 1 ? 'is' : 'are'} listed on this page or in the search.` : `Nobody has listed ${o.w.many ? 'any' : 'one'} ${o.where} yet. Ask for one: say what you need and when, and people and shops nearby can answer.`;
  if (!o.dayCents) return o.count || o.shops ? `You can rent ${o.w.a} on Ajar from a person or a small business nearby. ${live}` : `Looking for ${o.w.a} to rent? ${live}`;
  return `Renting ${o.w.a} costs an estimated ${money(o.dayCents)} a day${o.weekCents ? `, or about ${money(o.weekCents)} a week` : ''}.${o.buyCents && o.breakEven ? ` A new purchase is about ${money(o.buyCents)}, so renting is cheaper for fewer than ${o.breakEven} days of use.` : ''} ${live}`;
}
export interface QA { question: string; answer: string }
export function itemFaq(o: { w: Words; dayCents: number | null; buyCents: number | null; breakEven: number | null; count: number; shops?: number; medianCents: number | null; where: string }): QA[] {
  const { a, n, it, many } = o.w, out: QA[] = [];
  if (o.dayCents) out.push({ question: `How much does it cost to rent ${a}?`, answer: `We estimate about ${money(o.dayCents)} a day, based on typical peer-to-peer rental prices for this kind of item.${o.count ? ` Live listings ${o.where} ask a typical ${money(o.medianCents)} a day.` : o.shops ? ' Rental shops publish their own prices, shown on this page.' : ' There are no live listings to compare yet.'} Each lister sets their own price.` });
  if (o.buyCents && o.breakEven) out.push({ question: `Is it cheaper to rent or buy ${a}?`, answer: `Buying ${many ? 'them' : 'one'} new costs an estimated ${money(o.buyCents)}. At our estimated day price, buying costs the same as about ${o.breakEven} days of renting, so renting is cheaper if you need ${it} for fewer days than that.` });
  out.push({ question: `How do I rent ${a} on Ajar?`, answer: 'Open a listing, choose your days and send a rent request. The lister answers, and you sign the rental terms and pay on Ajar before you get the pickup details.' });
  out.push({ question: `Can I list my own ${n} for rent?`, answer: 'Yes. Listing is free. You set the price and rules, and keep the rental price less Ajar’s commission when a rental is paid.' });
  return out;
}
