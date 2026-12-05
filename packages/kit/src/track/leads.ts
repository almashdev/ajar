// Leads: capture from every form, unassigned-lead alerts, open pool, round-robin assignment (catalog section 6).
// What a person types is cleaned here before the one database call; the database holds the status flow and the rules.

export const LEAD_STATUSES = ['new', 'contacted', 'qualified', 'quoted', 'won', 'lost', 'spam'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export const OPEN_STATUSES: readonly LeadStatus[] = ['new', 'contacted', 'qualified', 'quoted'];

export interface RawLead { name?: unknown; email?: unknown; phone?: unknown; message?: unknown; source?: unknown; form?: unknown; consent_marketing?: unknown; brand?: unknown }
export interface CleanLead { name: string | null; email: string | null; phone: string | null; message: string | null; source: string; form: string; consent_marketing: boolean; brand: string | null }
export type LeadResult = { ok: true; lead: CleanLead } | { ok: false; message: string; field: 'contact' | 'email' | 'phone' | 'name' };

/** The brand a lead belongs to (a slug). Every lead, call, message and note carries one on a shared line. */
export const brandId = (v: unknown): string | null => (typeof v === 'string' && /^[a-z][a-z0-9-]{1,39}$/.test(v.trim()) ? v.trim() : null);
const str = (v: unknown, n: number): string | null => (typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ').slice(0, n) : null);
export const normaliseEmail = (v: unknown): string | null => { const s = str(v, 254)?.toLowerCase() ?? null; return s && /^[^@\s,;<>()]+@[^@\s,;<>()]+\.[^@\s,;<>()]{2,}$/.test(s) ? s : null; };
/** E.164 for North America when it can be; any other international number as digits with a plus; otherwise null. */
export function normalisePhone(v: unknown): string | null {
  const s = str(v, 40); if (!s) return null;
  const d = s.replace(/[^\d+]/g, '');
  const digits = d.replace(/\D/g, '');
  if (!s.startsWith('+') && digits.length === 10) return `+1${digits}`;
  if (!s.startsWith('+') && digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  return digits.length >= 8 && digits.length <= 15 && s.startsWith('+') ? `+${digits}` : null;
}

/** A lead needs a way to reach the person: an email or a phone number. Bad input says which field and why, in plain words. */
export function cleanLead(raw: RawLead): LeadResult {
  const email = normaliseEmail(raw.email), phone = normalisePhone(raw.phone);
  if (str(raw.email, 254) && !email) return { ok: false, field: 'email', message: 'That email address does not look right. Check it and try again.' };
  if (str(raw.phone, 40) && !phone) return { ok: false, field: 'phone', message: 'That phone number does not look right. Include the area code.' };
  if (!email && !phone) return { ok: false, field: 'contact', message: 'Add an email address or a phone number so we can reach you.' };
  return { ok: true, lead: { name: str(raw.name, 120), email, phone, message: str(raw.message, 2000), source: str(raw.source, 60) ?? 'site', form: str(raw.form, 60) ?? 'contact', consent_marketing: raw.consent_marketing === true, brand: brandId(raw.brand) } };
}

/** Same person, same day: one lead, however many times they press send. */
export function dedupeKey(l: Pick<CleanLead, 'email' | 'phone' | 'form'> & { brand?: string | null }, day = new Date().toISOString().slice(0, 10)): string {
  return `${l.brand ?? ''}|${l.email ?? l.phone}|${l.form}|${day}`;
}

export interface LeadRow { id: string; brand?: string | null; status: LeadStatus; created_at: string; assignee_staff_id: string | null; hold_until?: string | null }
/** Leads still unassigned after `afterMinutes` (default 10): the alert list. Held and closed leads are left out; oldest first. */
export function unassignedDue(rows: readonly LeadRow[], now: number, afterMinutes = 10): LeadRow[] {
  return rows.filter((r) => !r.assignee_staff_id && OPEN_STATUSES.includes(r.status) && now - Date.parse(r.created_at) >= afterMinutes * 60_000 && (!r.hold_until || Date.parse(r.hold_until) <= now))
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
}

/** Round-robin: the next staff member after the last one assigned, among those on duty. Null with nobody on duty (the lead stays in the open pool). */
export function nextAssignee(onDuty: readonly string[], lastAssigned: string | null): string | null {
  if (!onDuty.length) return null;
  const sorted = [...onDuty].sort();
  const i = lastAssigned ? sorted.findIndex((s) => s > lastAssigned) : 0;
  return sorted[i < 0 ? 0 : i]!;
}

/** Marketing consent is recorded per business: one business's consent never covers another. */
export interface Consent { business: string; channel: 'email' | 'text'; status: 'granted' | 'withdrawn' | 'none'; at: string; basis: 'express' | 'implied' | 'transactional' }
export const mayMarket = (c: readonly Consent[], business: string, channel: 'email' | 'text', now = Date.now()): boolean => {
  const mine = c.filter((x) => x.business === business && x.channel === channel).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
  if (!mine || mine.status !== 'granted') return false;
  // implied consent lapses after 6 months (CASL); express does not
  return mine.basis === 'express' || now - Date.parse(mine.at) < 182 * 86_400_000;
};
