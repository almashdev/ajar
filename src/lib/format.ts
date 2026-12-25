// Display helpers shared by pages and emails. Pure.
import { shortDate, shortWhen } from './dates.ts';
export const money = (cents: number | null | undefined, currency = 'CAD'): string =>
  cents === null || cents === undefined ? '' : new Intl.NumberFormat('en-CA', { style: 'currency', currency, minimumFractionDigits: cents % 100 === 0 ? 0 : 2 }).format(cents / 100);
// release 46 port: dates are written from Intl's numbers only (./dates.ts), so the server and the browser write the same text
export const day = (iso: string | null | undefined): string => shortDate(iso);
export const dayRange = (a: string, b: string): string => (a === b ? day(a) : `${day(a)} to ${day(b)}`);
export const when = (iso: string | null | undefined): string => shortWhen(iso);
/** Text that ends a sentence: one full stop, never two (a time already ends in "a.m." or "p.m."). */
export const endSentence = (s: string): string => (s.endsWith('.') ? s : `${s}.`);
export const CONDITIONS: Record<string, string> = { new: 'New', like_new: 'Like new', good: 'Good', well_used: 'Well used' };
export const STATUS_WORDS: Record<string, string> = {
  draft: 'Draft', review: 'In review', published: 'Live', photos_needed: 'Photos needed', paused: 'Paused', rejected: 'Not approved', archived: 'Removed',
  new: 'Waiting for the lister', needs_info: 'Question for the renter', offered: 'Offer from the lister', accepted: 'Accepted, waiting for payment', declined: 'Declined', confirmed: 'Confirmed', active: 'Picked up', returned: 'Returned',
  closed: 'Finished', cancelled: 'Cancelled', expired: 'Expired', disputed: 'In dispute'
};
export const REVIEW_WORDS: Record<string, string> = {
  lister_approval: 'Our team is reviewing your lister profile. Your listing goes live when it is approved.',
  listing_approval: 'Our team reviews listings in this category before they go live.',
  contact_details: 'The text has a phone number or email in it. Remove it and publish again; renters reach you through Ajar.',
  car: 'This is a car. Cars are listed on CarmaCars.ca: add it there as an owner, and it goes live after their team approves it. Your draft stays here.',
  car_send: 'This is a car. Cars are listed on CarmaCars.ca. We can send it there for you, or you can add it there yourself. Your draft stays here.',
  price_check: 'The price is higher than usual, so our team is taking a look.'
};
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** A phone number as typed, to E.164 (North America default). Null when it cannot be one. */
export function toE164(raw: string | null | undefined): string | null {
  const s = (raw ?? '').trim(); if (!s) return null;
  const d = s.replace(/[^\d+]/g, '');
  if (/^\+[1-9]\d{7,14}$/.test(d)) return d;
  const n = d.replace(/\D/g, '');
  if (n.length === 10) return `+1${n}`;
  if (n.length === 11 && n.startsWith('1')) return `+${n}`;
  return null;
}
