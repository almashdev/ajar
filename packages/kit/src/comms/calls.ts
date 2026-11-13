import { greeting, tagLabel, type Brand, type BusinessRecord, type Match, type OpenItem } from './brand.ts';

// The call pop-up. Every call rings everyone. The pop-up shows ONE person across ALL businesses: name, past calls and texts,
// notes, and open leads/jobs/bookings in every business, each labelled with its business. Per-business scripts are tabs.

export interface PersonNote { id: string; brand: string | null; body: string; at: string; author: string; from_call: boolean }
export interface LiveCall {
  id: string; thread_id: string; number: string; display: string; at: string; answered_at: string | null; ended_at: string | null;
  missed: boolean; live: boolean;
  /** The lookup result: each business that knows this number, default first. */
  match: Match;
  past: { calls: number; texts: number; lastAt: string | null };
  notes: PersonNote[];
  signals?: { level: 'cold' | 'warm' | 'hot'; top: string[] } | null;
}

export const CALLER_POLL_MS = 10_000;
export const DISMISS_KEEP_MS = 2 * 60 * 60_000;
export const visibleCalls = (calls: readonly LiveCall[], dismissed: Record<string, number>): LiveCall[] => calls.filter((c) => !(c.id in dismissed)).sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
export function pruneDismissed(d: Record<string, number>, now: number): Record<string, number> {
  const out: Record<string, number> = {}; for (const [k, v] of Object.entries(d)) if (typeof v === 'number' && now - v < DISMISS_KEEP_MS) out[k] = v; return out;
}
export const callerName = (c: Pick<LiveCall, 'match'>): string | null => c.match.records.find((r) => r.name.trim())?.name ?? null;
export const callerTitle = (c: LiveCall): string => callerName(c) ?? 'Unknown caller';
/** Every item of the caller in every business. */
export const allItems = (c: Pick<LiveCall, 'match'>): OpenItem[] => c.match.records.flatMap((r) => r.items);
export function callState(c: LiveCall): string { if (c.live) return c.answered_at ? 'On the phone now' : 'Ringing now'; return c.missed ? 'Missed call' : 'Call ended'; }
export function callTimer(c: Pick<LiveCall, 'at' | 'answered_at' | 'ended_at'>, now: number): string {
  const from = Date.parse(c.answered_at ?? c.at), to = c.ended_at ? Date.parse(c.ended_at) : now;
  const s = Number.isFinite(from) && Number.isFinite(to) ? Math.max(0, Math.floor((to - from) / 1000)) : 0;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
export function splitCalls(shown: readonly LiveCall[], minimized: Record<string, number>): { open: LiveCall[]; chips: LiveCall[] } {
  return { open: shown.filter((c) => !(c.id in minimized)), chips: shown.filter((c) => c.id in minimized) };
}

export function callerFirstName(c: LiveCall): string | null {
  const name = callerName(c)?.trim();
  if (!name || !/\p{L}/u.test(name) || name === c.display) return null;
  return name.split(/\s+/)[0] ?? null;
}
/** Read-out: the staff member's own name, no business. */
export const greetingFor = (c: LiveCall, staff: string): string => greeting(staff, callerFirstName(c));

/** The person's open items in every business, each with its business label; open first, then newest. */
export function itemsView(c: Pick<LiveCall, 'match'>, brands: readonly Brand[]): Array<OpenItem & { label_brand: string }> {
  return allItems(c).sort((a, b) => Number(b.open) - Number(a.open) || b.at - a.at).map((i) => ({ ...i, label_brand: tagLabel(brands, i.brand) }));
}
/** Notes across all businesses, newest first, each with its business label (untagged allowed). */
export function notesView(c: Pick<LiveCall, 'notes'>, brands: readonly Brand[]): Array<PersonNote & { label_brand: string }> {
  return [...c.notes].sort((a, b) => (a.at < b.at ? 1 : -1)).map((n) => ({ ...n, label_brand: tagLabel(brands, n.brand) }));
}
/** The one-tap tag: the matched business pre-selected (one match, or the default of several), every business as an
 *  alternative; null selection means untagged. A new caller has nothing pre-selected until a lead or job is made. */
export function tagChoice(c: Pick<LiveCall, 'match'>, brands: readonly Brand[]): { suggested: string | null; options: Array<{ id: string | null; label: string }> } {
  return { suggested: c.match.tagged, options: [...brands.map((b) => ({ id: b.id as string | null, label: b.name })), { id: null, label: 'Not tagged' }] };
}
/** Side-by-side records for several matches (default first); the business record the staff member switched to is `chosen`. */
export function recordTabs(c: Pick<LiveCall, 'match'>, brands: readonly Brand[], chosen?: string | null): Array<{ record: BusinessRecord; label: string; active: boolean }> {
  const pick = [chosen, c.match.tagged].find((x) => x && c.match.records.some((r) => r.brand === x));
  return c.match.records.map((r) => ({ record: r, label: tagLabel(brands, r.brand), active: r.brand === pick }));
}
export function noteProblem(body: string): string | null { const s = body.trim(); return !s ? 'Write the note' : s.length > 4000 ? 'Keep a note under 4,000 characters' : null; }

// ---------------------------------------------------------------- scripts (the call helper): one tab per business
export interface HelpSituation { code: string; title: string; steps: string[] }
export interface HelpFaq { code: string; q: string; a: string; keywords: string }
export interface BrandScripts { situations: HelpSituation[]; faq: HelpFaq[] }
export interface ScriptTab { id: string; label: string; active: boolean; scripts: BrandScripts }
/** One tab per business that has scripts, plus a shared tab ('*') when there is one. The active tab is the suggested business
 *  (or the one the staff member picked, `chosen`), else the first. Staff can switch at any time. */
export function scriptTabs(brands: readonly Brand[], all: Record<string, BrandScripts>, suggested: string | null, chosen?: string | null): ScriptTab[] {
  const ids = [...brands.map((b) => b.id).filter((id) => all[id]), ...(all['*'] ? ['*'] : [])];
  const pick = [chosen, suggested].find((x) => x && ids.includes(x)) ?? ids[0];
  return ids.map((id) => ({ id, label: id === '*' ? 'All businesses' : tagLabel(brands, id), active: id === pick, scripts: all[id]! }));
}
export function faqSearch(faq: readonly HelpFaq[], q: string, max = 5): HelpFaq[] {
  const words = q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);
  if (!words.length) return [];
  const plain = (s: string) => s.toLowerCase().replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  return faq.map((f, i) => { const title = plain(f.q), all = `${title} ${plain(f.a)} ${f.keywords.toLowerCase()}`; return { f, i, hit: words.every((w) => all.includes(w)), inTitle: words.filter((w) => title.includes(w)).length }; })
    .filter((x) => x.hit).sort((a, b) => b.inTitle - a.inTitle || a.i - b.i).slice(0, max).map((x) => x.f);
}

// ---------------------------------------------------------------- who rings, and the missed-call follow-up
export interface Agent { id: string; name: string; onDuty: boolean; direct?: string }
/** Every call rings everyone on duty. */
export const ringList = (agents: readonly Agent[]): Agent[] => agents.filter((a) => a.onDuty);

export interface MissedInput { call: Pick<LiveCall, 'missed'>; signer: string; hoursLine?: string; sentToday: boolean; now: number; quiet: { from: number; until: number; offsetMinutes: number } }
/** The follow-up text for a missed call: once a day per number, never in quiet hours, signed with a person's name and no
 *  business name. It answers their call, so a STOP on marketing does not block it. */
export function missedCallText(i: MissedInput): string | null {
  if (!i.call.missed || i.sentToday) return null;
  const local = new Date(i.now + i.quiet.offsetMinutes * 60_000); const h = local.getUTCHours() + local.getUTCMinutes() / 60;
  const quiet = i.quiet.from > i.quiet.until ? h >= i.quiet.from || h < i.quiet.until : h >= i.quiet.from && h < i.quiet.until;
  if (quiet) return null;
  return `Sorry we missed your call. Reply here and we will get back to you${i.hoursLine ? ` (${i.hoursLine})` : ''}.\n- ${i.signer}`;
}
