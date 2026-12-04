// Texts on the shared line: ONE thread per phone number, signed with a person's name. A text a business sends carries that
// business's name after the person's (owner rule 2026-11-25: every message is in the sending business's own branding); a
// text to a caller no business knows yet is signed with the name only. Business is a tag on a lead/job/note, not on the thread. STOP opts the number out of all MARKETING texts from every business;
// transactional texts about an open job or booking still go through.

export interface Thread { id: string; phone: string; lastAt: number; unread: number; marketingOptOut: boolean }
export interface Msg { id: string; direction: 'in' | 'out'; at: number; body: string }

export const isStop = (body: string): boolean => ['stop', 'stopall', 'unsubscribe', 'cancel', 'end', 'quit'].includes(body.trim().toLowerCase().replace(/[.!]+$/, ''));
export const isStart = (body: string): boolean => ['start', 'unstop'].includes(body.trim().toLowerCase().replace(/[.!]+$/, ''));

/** STOP or START changes the number's one thread; nothing else. */
export function applyKeyword(threads: readonly Thread[], phone: string, body: string): Thread[] {
  const flip = isStop(body) ? true : isStart(body) ? false : null;
  return threads.map((t) => (flip !== null && t.phone === phone ? { ...t, marketingOptOut: flip } : t));
}

/** The text signed with the sender's name and, when a business sends it, that business's name. Marketing adds the stop line. */
export function composeText(body: string, signer: string, kind: 'transactional' | 'marketing', brand?: string | null): string {
  const parts = [body.trim(), `- ${signer}${brand?.trim() ? `, ${brand.trim()}` : ''}`];
  if (kind === 'marketing') parts.push('Reply STOP to stop marketing texts.');
  return parts.join('\n');
}
/** Marketing needs consent for that business and no STOP. Transactional goes through when it is about an open job/booking, even after STOP. */
export function maySend(thread: Pick<Thread, 'marketingOptOut'> | null, kind: 'transactional' | 'marketing', o: { marketingConsent?: boolean; aboutOpenItem?: boolean }): { ok: true } | { ok: false; reason: 'opted_out' | 'no_consent' | 'no_open_item' } {
  if (kind === 'marketing') return thread?.marketingOptOut ? { ok: false, reason: 'opted_out' } : o.marketingConsent ? { ok: true } : { ok: false, reason: 'no_consent' };
  return o.aboutOpenItem ? { ok: true } : { ok: false, reason: 'no_open_item' };
}

export const inbox = (threads: readonly Thread[]): Thread[] => [...threads].sort((a, b) => b.lastAt - a.lastAt);
export const unreadTotal = (threads: readonly Thread[]): number => threads.reduce((n, t) => n + t.unread, 0);
