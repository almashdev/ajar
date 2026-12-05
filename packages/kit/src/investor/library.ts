// The investor Documents library (kit investor/, sql/investor-portal.sql.tmpl; reference platform release 50, 4300):
// what the investor portal and Admin > Investors read. Pure: the pages, the actions and the unit tests share it.

export interface LibraryVersion { id: string; version: number; file_kind: 'pdf' | 'link'; link_url: string | null; size_bytes: number | null; note: string | null; created_at: string; uploaded_by: string | null }
export interface LibraryItem { id: string; title: string; kind: string; version: number; file_kind: 'pdf' | 'link'; updated_at: string; updated_on: string; link_url: string | null; size_bytes?: number | null; archived?: boolean; history?: LibraryVersion[] }
export interface LibraryKind { key: string; label: string; items: LibraryItem[] }
export interface Library { kinds: LibraryKind[] }
export interface InvestorRow { id: string; name: string; email: string; status: 'active' | 'paused' | 'ended'; note: string | null; created_at: string; last_seen_at: string | null }
export interface InvestorAdmin { library: Library; investors: InvestorRow[] }
export interface InvestorNotice { item: string; version: number; title: string; at: string; read: boolean }
export interface InvestorMe { id: string; name: string; email: string; unread: number; notices: InvestorNotice[] }

/** The database's cap (app.investor_library_version.size_bytes). */
export const LIBRARY_MAX_BYTES = 20 * 1024 * 1024;

/** The sections with something to show (hidden items left out unless `admin`), in the database's order. */
export function shownKinds(lib: Library | null | undefined, admin = false): LibraryKind[] {
  return (lib?.kinds ?? []).map((k) => ({ ...k, items: k.items.filter((i) => admin || !i.archived) })).filter((k) => admin || k.items.length > 0);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "November 24, 2026" from a Toronto date (YYYY-MM-DD) or an ISO time. */
export function longDate(s: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s ?? '');
  return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}` : '';
}
/** "Version 2, updated November 24, 2026" */
export const versionLine = (i: Pick<LibraryItem, 'version' | 'updated_on'>): string => `Version ${i.version}, updated ${longDate(i.updated_on)}`;

/** Where an investor's row opens: the portal route that checks the session and signs a 5-minute link. */
export const itemHref = (base: string, i: Pick<LibraryItem, 'id'>): string => `${base.replace(/\/$/, '')}/documents/${i.id}`;

/** A PDF starts with %PDF- */
export const isPdf = (b: Uint8Array): boolean => b.length > 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d;

/** The file name a download gets: the title in plain characters, with its version. */
export const downloadName = (title: string, version: number): string => `${(title.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'document').slice(0, 80)}-v${version}.pdf`;

/** A deck link an Admin gives: https only, at most 500 characters. */
export const validLink = (s: string): boolean => /^https:\/\/[^\s<>"]{3,}$/.test(s) && s.length <= 500;

/** "1.2 MB" */
export function fileSize(n: number | null | undefined): string {
  if (!n) return '';
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

/** The ready documents a business keeps for its investors, as the library's sections name them (seed list for Admin). */
export const STANDARD_DOCUMENTS: ReadonlyArray<{ kind: string; title: string }> = [
  { kind: 'business_plan', title: 'Business plan' },
  { kind: 'financial_forecast', title: 'Financial forecast' },
  { kind: 'pitch_deck', title: 'Pitch deck' }
];
