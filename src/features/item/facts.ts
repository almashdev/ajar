import { day, money, plural } from '../../lib/format.ts';

// What an item page says about a member, the ways to get an item, and the questions people ask. Pure, the same on the website and in
// the phone app, and only from facts we hold: what is not known is left out or said once, never guessed.
export interface Who { first: string; since: string; business?: string | null; email_checked?: boolean; phone_checked?: boolean; id_checked?: boolean; rentals?: number; listings?: number }
export const checksOf = (w: Who): string[] => [...(w.id_checked ? ['ID checked'] : []), ...(w.email_checked ? ['Email confirmed'] : []), ...(w.phone_checked ? ['Phone confirmed'] : [])];
export const whoLine = (w: Who): string => [`On Ajar since ${day(w.since)}`, ...(w.rentals ? [plural(w.rentals, 'finished rental')] : []), ...(w.listings ? [plural(w.listings, 'item')] : [])].join(', ');

export interface Handover { delivery: { km: number; base_cents: number; km_cents: number } | null; shipping: { name: string; lead_days: number; both_ways: boolean; regions: string[]; cents: number } | null }
export function getItRows(x: { place: string; handoff: Handover | null; currency: string }): Array<[string, string]> {
  const d = x.handoff?.delivery, s = x.handoff?.shipping;
  return [['Pickup', `Free, in ${x.place}. You get the address once the rental is booked.`],
    ...(d ? [['Delivery', `Within ${d.km} km, from ${money(d.base_cents, x.currency)}${d.km_cents ? ` plus ${money(d.km_cents, x.currency)} a km` : ''}.`] as [string, string]] : []),
    ...(s ? [['Shipping', `${plural(s.lead_days, 'day')} to arrive${s.regions.length ? `, to ${s.regions.join(', ')}` : ''}${s.both_ways ? ', return label included' : ''}.`] as [string, string]] : [])];
}
export const cancelLines = (fullHours: number, latePercent: number): string[] => ['Before the lister says yes and you pay: free, any time.', `${fullHours} hours or more before the pickup day: you get everything back.`, `Later: ${latePercent} percent of the rental price comes back.`, 'If the lister cancels: you get everything back.'];

export interface FaqFacts { title: string; place: string; nights: boolean; minDays: number; deposit: string | null; instant: boolean; delivers: boolean; ships: boolean; hourly: boolean; feePercent?: number }
/** The questions every renter has, answered from this listing. */
export function itemFaq(f: FaqFacts): Array<{ q: string; a: string }> {
  const unit = f.nights ? 'night' : 'day';
  return [
    { q: 'How do I rent it?', a: `Choose your ${f.hourly ? 'time' : `${unit}s`} and send the request. ${f.instant ? 'With a checked ID or an earlier rental on Ajar you are accepted at once.' : 'The lister says yes or no, and we email you.'} You pay on Ajar only after the yes.` },
    { q: 'What does it cost in all?', a: `The price${f.feePercent ? `, a ${f.feePercent}% service fee` : ', the service fee'} and tax. You see the full total before you send anything.` },
    { q: 'Is there a deposit?', a: f.deposit ? `Yes, a hold of ${f.deposit} on your card. It is not a charge and goes away after the return.` : 'No, this item has no deposit hold.' },
    { q: `What is the shortest ${f.nights ? 'stay' : 'rental'}?`, a: f.hourly ? 'It rents by the hour. The form shows the times.' : `${plural(f.minDays, unit)}.` },
    { q: 'Can I get it delivered?', a: f.delivers || f.ships ? `Yes. The lister ${[f.delivers ? 'delivers nearby' : '', f.ships ? 'ships it' : ''].filter(Boolean).join(' and ')}: the form shows the price for your postal code. Pickup in ${f.place} is free.` : `You pick it up in ${f.place}. Ask the lister if you need another way.` },
    ...(f.nights ? [] : [{ q: 'What if I need it longer?', a: 'Ask for more days on your rental page. The lister answers, and you pay the difference on Ajar.' }])
  ];
}
/** What a shop did not publish, said once. */
export const askShopAbout = (x: { price: boolean }): string => `We check these for you: ${[...(x.price ? [] : ['the price']), 'free dates', 'deposit', 'delivery', 'opening hours'].join(', ')}.`;

export interface Completeness { done: number; of: number; next: string[] }
/** How complete a listing is, and what renters ask for that it does not say yet, the most asked first. */
export function completeness(x: { photos: number; description: string; included: string; rules: string; price_week: boolean; price_day: boolean; attributes: number; attributes_of: number; delivers: boolean; condition: boolean; title: string }): Completeness {
  const parts: Array<[boolean, string]> = [
    [x.title.trim().length >= 12, 'A title with the kind, brand or size'], [x.price_day, 'A price'], [x.photos >= 1, 'A photo'], [x.photos >= 4, 'At least 4 photos: whole, close up, what comes with it'], [x.description.trim().length >= 120, 'A few sentences: what it is, what it is good for'],
    [x.included.trim().length > 0, 'What is included: renters ask this first'], [x.condition, 'Its condition'], [x.price_week, 'A week price: longer rentals choose it'], [x.attributes >= Math.min(2, x.attributes_of), 'The details for its category'], [x.rules.trim().length > 0, 'Your rules'], [x.delivers, 'Delivery or shipping, if you can']];
  return { done: parts.filter(([ok]) => ok).length, of: parts.length, next: parts.filter(([ok]) => !ok).map(([, w]) => w) };
}
