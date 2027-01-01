import { daysOf, one, type SP } from '../feed/query.ts';

// Rent by kind (REQ-053): what the address of a pick may ask, and the words around it, for the pages, the app and the tests. Pure. The
// kinds and the pick itself are in the database (app.pick_kinds, app.api_pick, 0257).
export const PICK = '/pick';
export const PICK_H1 = 'Pick a kind. We pick the item.', PICK_LEAD = 'The lowest price a day near you, and you see it before you send anything.';
export const NONE = 'Nothing of this kind has a price near there right now. Try another town, or look through the whole list.';
export const PICKED = 'Our pick: the lowest price a day near you. If it has to change, we look for another one of the same kind, and you say yes first if it costs more.';
export interface PickAsk { kind: string; start: string; end: string }
export const kindOf = (v: string | string[] | undefined): string => (/^[a-z_]{2,20}$/.test(one(v)) ? one(v) : '');
/** What the address asks; days that make no sense are dropped. */
export function readPick(sp: SP, today?: string): PickAsk {
  const d = daysOf(one(sp.start), one(sp.end), today);
  return { kind: kindOf(sp.kind), start: d?.[0] ?? '', end: d?.[1] ?? '' };
}
/** The page of the picked item, with the days already in its form. */
export const pickedHref = (url: string, a: PickAsk): string => `${url}?${new URLSearchParams({ pick: a.kind, start: a.start, end: a.end })}`;
