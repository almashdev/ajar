import { count, money } from '../../lib/format.ts';

// What an item page says about its price and about a request, the same on the website and in the phone app. It is a request
// for the item on some days, never a question about it, and nothing about how it is handled (REQ-052).
type Rates = { day: number | null; weekend: number | null; week: number | null; flat: number | null };
/** The price the shop states, for the shortest time it names, and its other prices. No price: "Price on request". */
export function rates(x: Rates): { main: [string, string]; others: string[] } {
  const all = ([[x.day, 'a day'], [x.weekend, 'a weekend'], [x.week, 'a week'], [x.flat, 'to rent']] as const).filter(([v]) => v).map(([v, w]): [string, string] => [money(v), w]);
  return { main: all[0] ?? ['Price on request', ''], others: all.slice(1).map((a) => a.join(' ')) };
}
/** Every price the shop states, as rows: what for, how much, and what that is a day. */
export function priceRows(x: Rates): Array<[string, string, string]> {
  const a = (c: number, days: number) => `${money(Math.round(c / days))} a day`;
  return [...(x.day ? [['A day', money(x.day), '']] : []), ...(x.weekend ? [['A weekend', money(x.weekend), '']] : []), ...(x.week ? [['A week', money(x.week), a(x.week, 7)]] : []), ...(x.flat ? [['To rent', money(x.flat), 'the shop says for how long']] : [])] as Array<[string, string, string]>;
}
/** "12 km from you", "12 km from Mississauga"; nothing inside the visitor's own town. */
export const awayText = (km: number | null, here: { name: string; me: boolean }, place: string): string => (km === null || (!here.me && here.name === place) ? '' : `, ${km < 1 ? 'under 1' : count(Math.round(km))} km from ${here.me ? 'you' : here.name}`);
/** What an example of the kind is: a drawing of ours, or a photo. */
export const exampleTag = (src: string) => (src.startsWith('/examples/drawn/') ? 'Example picture' : 'Example photo');
export const exampleNote = (src: string) => `${exampleTag(src)}, not the exact item`;
/** After sending: the heading and one line. */
export const PASSED = 'That pickup time has passed. Choose a later time or another day.';
export const SENT: [string, string] = ['Request sent', 'We will email you to confirm your price and dates.'];
/** What a request asks besides the days, the same on the website and in the phone app (REQ-051). */
export const HEARD: Array<[string, string]> = [['google', 'Google'], ['instagram', 'Instagram'], ['tiktok', 'TikTok'], ['facebook', 'Facebook'], ['fb_marketplace', 'Facebook Marketplace'], ['kijiji', 'Kijiji'], ['word_of_mouth', 'A friend or family'], ['repeat', 'I rented before'], ['other', 'Somewhere else']];
export const TIMES: Array<[string, string]> = Array.from({ length: 29 }, (_, i) => { const m = 420 + i * 30, h = Math.floor(m / 60), mm = m % 60; return [`${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`, `${((h + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`]; });
