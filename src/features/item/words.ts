import { count, day, money } from '../../lib/format.ts';

// What an item page says about its price and about a request, the same on the website and in the phone app. A visitor is never
// told that a shop has a request it does not have: a shop that has not joined gets nothing from Ajar.
type Rates = { day: number | null; weekend: number | null; week: number | null; flat: number | null };
/** The price the shop states, for the shortest time it names, and its other prices. No price: "Ask for price". */
export function rates(x: Rates): { main: [string, string]; others: string[] } {
  const all = ([[x.day, 'a day'], [x.weekend, 'a weekend'], [x.week, 'a week'], [x.flat, 'to rent']] as const).filter(([v]) => v).map(([v, w]): [string, string] => [money(v), w]);
  return { main: all[0] ?? ['Ask for price', ''], others: all.slice(1).map((a) => a.join(' ')) };
}
/** Every price the shop states, as rows: what for, how much, and what that is a day. */
export function priceRows(x: Rates): Array<[string, string, string]> {
  const a = (c: number, days: number) => `${money(Math.round(c / days))} a day`;
  return [...(x.day ? [['A day', money(x.day), '']] : []), ...(x.weekend ? [['A weekend', money(x.weekend), '']] : []), ...(x.week ? [['A week', money(x.week), a(x.week, 7)]] : []), ...(x.flat ? [['To rent', money(x.flat), 'the shop says for how long']] : [])] as Array<[string, string, string]>;
}
export const readOn = (x: Rates & { read_at: string }, shop: string) => (rates(x).main[1] ? `The price on ${shop}\u2019s own website on ${day(x.read_at)}. The shop confirms it.` : `${shop} names no price on its website.`);
/** "12 km from you", "12 km from Mississauga"; nothing inside the visitor's own town. */
export const awayText = (km: number | null, here: { name: string; me: boolean }, place: string): string => (km === null || (!here.me && here.name === place) ? '' : `, ${km < 1 ? 'under 1' : count(Math.round(km))} km from ${here.me ? 'you' : here.name}`);
/** What an example of the kind is: a drawing of ours, or a photo. */
export const exampleTag = (src: string) => (src.startsWith('/examples/drawn/') ? 'Example picture' : 'Example photo');
export const exampleNote = (src: string) => `${exampleTag(src)}, not the exact item`;
export const ASK = { closed: (shop: string) => `${shop} does not take requests on Ajar yet.`, team: 'Or let our team ask for you', teamNote: (shop: string) => `A person on our team contacts ${shop} and emails you the answer. Free, and it books nothing.`, shopNote: 'The shop answers here. Free, and it books nothing.' };
/** After sending: the heading and what happens now. */
export const sentWords = (x: { joined: boolean; business: string; chase: boolean }): [string, string] => (x.joined
  ? [`${x.business} has your request`, `The shop answers on Ajar and we email you.${x.chase ? ' If there is no answer within the hour (we skip the night), we ask the next nearest similar item. You can stop that.' : ''}`]
  : ['Our team has your request', `A person on our team contacts ${x.business} for you, and we email you the answer.${x.chase ? ' We also ask people on Ajar with a similar item nearby. The first yes wins, and you can stop it.' : ''}`]);
export const HOW_JOINED = ['Choose your days and say what you need.', '{shop} answers here and we email you.', 'You say yes or no. Asking is free and books nothing.'];
export const HOW_TEAM = ['Choose your days and say what you need.', 'A person on our team contacts {shop} for you.', 'We email you the answer: the price, the dates and any deposit. Asking is free and books nothing.'];
/** What a request asks besides the days, the same on the website and in the phone app (REQ-051). */
export const HEARD: Array<[string, string]> = [['google', 'Google'], ['instagram', 'Instagram'], ['tiktok', 'TikTok'], ['facebook', 'Facebook'], ['fb_marketplace', 'Facebook Marketplace'], ['kijiji', 'Kijiji'], ['word_of_mouth', 'A friend or family'], ['repeat', 'I rented before'], ['other', 'Somewhere else']];
export const TIMES: Array<[string, string]> = Array.from({ length: 29 }, (_, i) => { const m = 420 + i * 30, h = Math.floor(m / 60), mm = m % 60; return [`${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`, `${((h + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`]; });
