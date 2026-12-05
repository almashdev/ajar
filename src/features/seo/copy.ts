// Words for the programmatic pages. Every sentence is built from a value on the page (a price, a count, a use) and a
// missing value drops its sentence; nothing is filler. Titles and descriptions are kept inside the kit's length limits.
import { money } from '@/lib/format';
export const clip = (s: string, n: number): string => (s.length <= n ? s : `${s.slice(0, n - 1).replace(/[\s,;:(-]+\S*$/, '').trimEnd()}`);
const lc = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
export const fitTitle = (s: string): string => clip(s, 52);
/** A description between 70 and 158 characters: the lead, then as many extras as fit. */
export function fitDescription(lead: string, extras: string[]): string {
  let d = lead;
  for (const e of extras) if (`${d} ${e}`.length <= 158) d = `${d} ${e}`;
  if (d.length < 70) d = `${d} Compare prices, see how renting works on Ajar and list yours.`;
  return clip(d, 158);
}
export interface QA { question: string; answer: string }
export function itemFaq(o: { name: string; dayCents: number | null; buyCents: number | null; breakEven: number | null; count: number; medianCents: number | null; where: string }): QA[] {
  const n = lc(o.name), out: QA[] = [];
  if (o.dayCents) out.push({ question: `How much does it cost to rent a ${n}?`, answer: `We estimate about ${money(o.dayCents)} a day, based on typical peer-to-peer rental prices for this kind of item.${o.count ? ` Live listings ${o.where} ask a typical ${money(o.medianCents)} a day.` : ' There are no live listings to compare yet.'} Each lister sets their own price.` });
  if (o.buyCents && o.breakEven) out.push({ question: `Is it cheaper to rent or buy a ${n}?`, answer: `A new one costs an estimated ${money(o.buyCents)}. At our estimated day price, buying costs the same as about ${o.breakEven} days of renting, so renting is cheaper if you need it for fewer days than that.` });
  out.push({ question: `How do I rent a ${n} on Ajar?`, answer: 'Open a listing, choose your days and send a rent request. The lister answers, and you sign the rental terms and pay on Ajar before you get the pickup details.' });
  out.push({ question: `Can I list my own ${n} for rent?`, answer: 'Yes. Listing is free. You set the price and rules, and keep the rental price less Ajar’s commission when a rental is paid.' });
  return out;
}
