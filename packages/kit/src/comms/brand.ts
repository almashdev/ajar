// Businesses on the shared line. All Almash businesses except CarmaCars share ONE phone number, and the line does NOT guess
// which business a call or text is for. Every call rings everyone; the greeting is the staff member's own name; one thread per
// phone number. The caller is one person across ALL businesses. Routing is by which business database the number exists in
// (`lookupAll` / `routeCaller`); the business is a TAG on a lead, job, booking or note (`brand` is that tag's id), pre-selected
// from the match, one tap to change. Untagged is allowed.

export interface Brand {
  id: string;            // slug, e.g. 'zillions'
  name: string;          // "Zillions Cleaning" (shown as the tag label)
  hoursLine?: string;
}
/** An open item of the caller in any business: a lead, a job or a booking. */
export interface OpenItem { kind: 'lead' | 'job' | 'booking'; id: string; label: string; brand: string | null; status: string; at: number; open: boolean }

/** One business's record of the caller, found by looking the number up in that business's customer records. */
export interface BusinessRecord { brand: string; customerId: string; name: string; items: OpenItem[] }
export interface Match { mode: 'one' | 'several' | 'none'; /** businesses that know this number, default first */ records: BusinessRecord[]; /** the business the pop-up opens (auto-tag); null for a new caller */ tagged: string | null; unreachable: string[] }

const latest = (r: BusinessRecord, open: boolean) => Math.max(0, ...r.items.filter((i) => !open || i.open).map((i) => i.at));
/** Routing by which business database the number exists in (spec 10b). One match: that business. Several: the one with the
 *  most recent open item (job, booking or lead), else the most recent item of any state, else alphabetical; staff can switch.
 *  None: a new caller, untagged. `unreachable` lists businesses whose lookup failed, so the pop-up can say so. */
export function routeCaller(records: readonly BusinessRecord[], brands: readonly Brand[], unreachable: readonly string[] = []): Match {
  const known = new Set(brands.map((b) => b.id));
  const rs = records.filter((r) => known.has(r.brand)).sort((a, b) => latest(b, true) - latest(a, true) || latest(b, false) - latest(a, false) || a.brand.localeCompare(b.brand));
  return { mode: rs.length === 0 ? 'none' : rs.length === 1 ? 'one' : 'several', records: rs, tagged: rs[0]?.brand ?? null, unreachable: [...unreachable] };
}

export type Lookup = (phone: string) => Promise<BusinessRecord | null>;
/** Looks the number up in every business at once (each business's internal API). A slow or failing business never blocks
 *  the call: it is reported as unreachable and the others still show. */
export async function lookupAll(phone: string, lookups: Readonly<Record<string, Lookup>>, brands: readonly Brand[], timeoutMs = 2500): Promise<Match> {
  const out: BusinessRecord[] = [], bad: string[] = [];
  await Promise.all(Object.entries(lookups).map(async ([id, find]) => {
    try {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const r = await Promise.race([find(phone), new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), timeoutMs); })]);
        if (r) out.push({ ...r, brand: id });
      } finally { clearTimeout(timer); }
    } catch { bad.push(id); }
  }));
  return routeCaller(out, brands, bad);
}

export const brandOf = (brands: readonly Brand[], id: string | null | undefined): Brand | null => brands.find((b) => b.id === id) ?? null;
export const tagLabel = (brands: readonly Brand[], id: string | null | undefined): string => brandOf(brands, id)?.name ?? 'Not tagged';

/** The greeting: the staff member's own name and no business name. Knows the caller's first name when we have one. */
export function greeting(staff: string, callerFirst?: string | null): string {
  return callerFirst ? `Hi ${callerFirst}, this is ${staff}. How can I help?` : `Hello, this is ${staff}. How can I help?`;
}
