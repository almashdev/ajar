// The staff item catalogue (migration 0130): its shapes and words, shared by the website screen and the phone app's view.
export interface ItemPageRow { slug: string; name: string; category_id: string; source: string; buy_cents: number | null; popular: boolean; popular_sort: number | null; hidden_reason: string | null }
export interface ItemPageOne extends ItemPageRow { kind: string; source_url: string | null; buy_basis: string; staff_choice: 'show' | 'hide' | null; group: string | null; fact_count: number; min_facts: number }
export interface ItemPageCategory { id: string; name: string; shown: number; hidden: number; rent_day_pct: number | null; min_day_cents: number | null; basis: string | null }
export interface ItemPages { one: ItemPageOne | null; total: number; page: number; rows: ItemPageRow[]; reasons: Record<string, number>; categories: ItemPageCategory[] }
export const PER = 50;
export const STATES: ReadonlyArray<readonly [string, string]> = [['shown', 'Shown'], ['popular', 'Popular'], ['hidden', 'Hidden'], ['all', 'All']];
export const REASON: Record<string, string> = { weapon: 'Weapon or ammunition', single: 'One make or one object', named: 'A name, not a kind of thing', historical: 'Museum or historical', not_rentable: 'Nobody rents it', unsure: 'The rule is not sure', staff: 'Hidden by a person' };
export const stateLine = (r: { hidden_reason: string | null; popular: boolean; popular_sort: number | null }): string => (r.hidden_reason ? `Hidden: ${(REASON[r.hidden_reason] ?? r.hidden_reason).toLowerCase()}` : r.popular ? `Popular${r.popular_sort ? `, number ${r.popular_sort}` : ''}` : 'Shown');
/** What the screen asks for, from the address; anything else is dropped. */
export function itemPagesQuery(g: (k: string) => string | undefined): { q: string; category: string; state: string; reason: string; page: number; slug: string } {
  const id = (s: string | undefined, n: number) => (s && /^[a-z0-9_-]+$/.test(s) ? s.slice(0, n) : '');
  const state = STATES.some(([k]) => k === g('state')) ? g('state')! : 'shown', reason = g('reason') && REASON[g('reason')!] ? g('reason')! : '';
  return { q: (g('q') ?? '').slice(0, 80), category: id(g('category'), 60), state: reason ? 'hidden' : state, reason, page: Math.min(Math.max(Number(g('page')) || 1, 1), 2000), slug: id(g('slug'), 120) };
}
