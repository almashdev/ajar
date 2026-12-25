// REQ-050: a door call answers with the emails that must follow it ("notices"); staff actions send them (src/server/actions/staff.ts).
// For an agent the route sends them, and only after a confirmed change: a preview was rolled back. The agent sees which emails
// go out, never an address.
export interface Notice { code: string; to: string[]; data: Record<string, unknown> }
type Out = Record<string, unknown>;
export function splitNotices(out: Out | null, confirmed: boolean): { out: Out | null; send: Notice[] } {
  let send: Notice[] = [];
  if (!out) return { out, send };
  const clean = { ...out };
  for (const k of ['result', 'would_answer']) {
    const v = clean[k];
    if (!v || typeof v !== 'object' || Array.isArray(v) || !Array.isArray((v as Out).notices)) continue;
    const { notices, ...rest } = v as Out & { notices: Notice[] };
    if (k === 'result' && confirmed && clean.ok === true) send = notices;
    clean[k] = { ...rest, emails: notices.map((n) => n.code) };
  }
  return { out: clean, send };
}
