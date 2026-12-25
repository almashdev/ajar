// Refreshing a written page (platform REQ-110): the prompt for a draft and the checks on what comes back. Pure, unit tested.
// A draft may only use the current text and the live facts it is given; a figure that is in neither is refused, so the model
// can not put an invented number in front of a person who is about to press Approve.
import { rewriteReasonText } from '@almash/kit/src/seo/gsc-sync.ts';

export interface PageText { title: string; body: string; meta_title: string; meta_description: string }
export interface RefreshOne {
  id: string; path: string; reason: string; status: 'queued' | 'drafted'; clicks: number; impressions: number; position: number | null; queries: Array<{ query: string }>;
  draft: PageText | null; draft_by: 'ai' | 'staff' | null; drafted_at: string | null; now: PageText; changed_at: string; facts: Record<string, unknown>; categories: string[] | null;
}
export const reasonText = (r: string): string => (r === 'staff' ? 'Added by a person' : rewriteReasonText(r));

const SYSTEM = 'You edit help articles for Ajar, a marketplace where people rent things from people nearby. Correct what is out of date and answer the searches better. Keep what is still right. '
  + 'Plain words, short sentences, Canadian spelling, no dashes longer than a hyphen, no exclamation marks, no invented facts, reviews, names or numbers: use only the CURRENT TEXT and the FACTS. '
  + 'Text rules: "## " starts a heading, "- " a list item, a blank line between paragraphs, links stay exactly as [words](/path). '
  + 'Answer with JSON: title (3 to 90 characters), body, meta_title (20 to 60 characters), meta_description (70 to 160 characters).';
export const DRAFT_SCHEMA = { type: 'object', properties: { title: { type: 'string' }, body: { type: 'string' }, meta_title: { type: 'string' }, meta_description: { type: 'string' } }, required: ['title', 'body', 'meta_title', 'meta_description'] };
const facts = (o: RefreshOne): string => [...Object.entries(o.facts).map(([k, v]) => `${k}: ${String(v)}`), ...(o.categories?.length ? [`Rental categories (${o.categories.length}): ${o.categories.join(', ')}`] : [])].join('\n');
export const draftPrompt = (o: RefreshOne): { system: string; user: string } => ({
  system: SYSTEM,
  user: `WHY: ${reasonText(o.reason)}\n${o.queries.length ? `SEARCHES THAT SHOW THIS PAGE: ${o.queries.slice(0, 12).map((x) => x.query).join('; ')}\n` : ''}FACTS (live settings, always right):\n${facts(o)}\n\nCURRENT TITLE: ${o.now.title}\nCURRENT SEARCH TITLE: ${o.now.meta_title}\nCURRENT SEARCH DESCRIPTION: ${o.now.meta_description}\n\nCURRENT TEXT:\n${o.now.body}`
});

const numbers = (s: string): string[] => (s.match(/\d[\d.,]*/g) ?? []).map((x) => x.replace(/,/g, '').replace(/\.+$/, ''));
const links = (s: string): string[] => [...s.matchAll(/\]\(([^)]*)\)/g)].map((m) => m[1]!);
/** What is wrong with a draft, in plain words; empty when a person may read it. */
export function draftFaults(o: RefreshOne, d: PageText): string[] {
  const out: string[] = [], all = `${d.title}\n${d.body}\n${d.meta_title}\n${d.meta_description}`;
  if (d.title.length < 3 || d.title.length > 140) out.push('the title length');
  if (d.body.length < 200 || d.body.length > 40_000) out.push('the text length');
  if (d.meta_title.length < 20 || d.meta_title.length > 60) out.push('the search title length');
  if (d.meta_description.length < 70 || d.meta_description.length > 160) out.push('the search description length');
  const known = new Set(numbers(`${o.now.title}\n${o.now.body}\n${o.now.meta_title}\n${o.now.meta_description}\n${facts(o)}`));
  const made = [...new Set(numbers(all))].filter((n) => !known.has(n));
  if (made.length) out.push(`a number that is in neither the page nor the facts (${made.slice(0, 5).join(', ')})`);
  const had = new Set(links(o.now.body)), added = links(d.body).filter((l) => !had.has(l));
  if (added.length) out.push(`a link the page did not have (${added.slice(0, 3).join(', ')})`);
  if (/[\u2013\u2014]/.test(all)) out.push('a long dash');
  if (/<[a-z/]/i.test(all)) out.push('HTML');
  return out;
}
/** The model's JSON as a page text, or null. */
export function parseDraft(s: string): PageText | null {
  try {
    const j = JSON.parse(s.replace(/^```(?:json)?\s*|\s*```$/g, '')) as Record<string, unknown>;
    const t = (k: string) => (typeof j[k] === 'string' ? (j[k] as string).trim() : '');
    const d = { title: t('title'), body: t('body'), meta_title: t('meta_title'), meta_description: t('meta_description') };
    return d.title && d.body ? d : null;
  } catch { return null; }
}
