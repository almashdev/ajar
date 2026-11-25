// What's new for investors (reference platform release 50, 4300): built from the business's release notes, the same
// generated file the investor deck reads (kit learn: docs/releases/rNN.md into src/content/deck-updates.json), so
// nothing is read from the database. Nothing on the deny list is ever shown: another business's name, a vendor or
// tool, a cost or price, or build talk (schema, migrations, CI). A release with nothing left shows no points.
import type { DeckUpdate } from '../learn/types.ts';

export interface FeedItem { id: string; title: string; date: string | null; points: string[] }

/** Vendors, tools and build words an investor update never names. */
export const FEED_DENY: readonly RegExp[] = [
  /\$\s?\d/, /\b\d+(\.\d+)?\s?%/, /\b(cost|costs|price|prices|pricing|salary|wage|budget|invoice amount)\b/i,
  /\b(Stripe|Helcim|Amazon|SES|Resend|Cloudflare|OVH|Quo|Supabase|Postgres|GitHub|Vercel|Expo|Capacitor|Firebase|Twilio|OpenAI|Anthropic|Claude|Fable)\b/,
  /\b(CI|e2e|schema|migration|migrations|deploy|deployed|lint|typecheck|build machine|security audit|hotfix)\b/i,
  /`/
];

const plain = (s: string): string => s.replace(/\*\*|__/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim();
const cleanTitle = (t: string): string => plain(t).replace(/^R\d+[a-z]?\s*(port)?\s*:\s*/i, '');

/** The investor feed: newest first (dated releases first, then those not live yet), at most `limit` releases.
 *  `brands` are the names of the business's sister businesses (never shown: each portal names its own business only). */
export function investorFeed(updates: readonly DeckUpdate[], o: { brands?: readonly string[]; limit?: number; points?: number } = {}): FeedItem[] {
  const deny = [...FEED_DENY, ...(o.brands ?? []).filter((b) => b.trim().length > 1).map((b) => new RegExp(`\\b${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'))];
  const ok = (s: string) => !deny.some((r) => r.test(s));
  const rows = updates.map((u) => ({
    id: u.id, date: u.date && /^\d{4}-\d{2}-\d{2}/.test(u.date) ? u.date.slice(0, 10) : null,
    title: ok(cleanTitle(u.title)) ? cleanTitle(u.title) : `Release ${u.id.replace(/^r/i, '').toUpperCase()}`,
    points: u.points.map(plain).filter((p) => p.length > 3 && ok(p)).slice(0, o.points ?? 6)
  })).filter((r) => r.points.length > 0);
  rows.sort((a, b) => (a.date && b.date ? b.date.localeCompare(a.date) : a.date ? -1 : b.date ? 1 : b.id.localeCompare(a.id, undefined, { numeric: true })));
  return rows.slice(0, o.limit ?? rows.length);
}
