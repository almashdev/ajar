// "What's new": the notes of each release for one audience, and which one a person still has to see.
// Pure functions; the brand keeps the notes in code and the "seen" marks in its own database.
export interface ReleaseNote { release: string; date: string; summary: string; items: string[] }

const ID = /^[a-z0-9][a-z0-9_-]{0,31}$/;

/** A note list a brand can trust: every release id unique and well formed, a date, a summary and at least one item, no long dashes. */
export function checkNotes(notes: ReleaseNote[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const n of notes) {
    if (!ID.test(n.release)) out.push(`${n.release}: the release id must be lower case letters, digits, - or _`);
    if (seen.has(n.release)) out.push(`${n.release}: listed twice`);
    seen.add(n.release);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(n.date)) out.push(`${n.release}: the date must be YYYY-MM-DD`);
    if (!n.summary.trim()) out.push(`${n.release}: no summary`);
    if (n.items.length === 0 || n.items.some((i) => !i.trim())) out.push(`${n.release}: needs at least one non-empty item`);
    if ([n.summary, ...n.items].some((t) => /[\u2013\u2014]/.test(t))) out.push(`${n.release}: no long dashes in the words`);
  }
  return out;
}

/** The newest note (by date, then id) and whether it should open by itself: only when this person has not seen it. */
export function pickRelease(notes: ReleaseNote[], seen: readonly string[]): { latest: ReleaseNote; autoOpen: boolean } | null {
  const latest = [...notes].sort((a, b) => (a.date === b.date ? (a.release < b.release ? 1 : -1) : a.date < b.date ? 1 : -1))[0];
  return latest ? { latest, autoOpen: !seen.includes(latest.release) } : null;
}

export function prettyDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return `${months[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}`;
}
