import Link from 'next/link';
import { asStaff, requireStaff } from '@/server/staff';
import { CLAIM_STATE } from '@/features/handover/words';
import { LEAD_STATE, sayState } from '@/features/staff/words';
import { STATUS_WORDS } from '@/lib/format';

interface Hit { kind: 'rental' | 'account' | 'lead' | 'claim' | 'listing'; title: string; detail: string | null; status?: string; url: string }
const KINDS: Array<[Hit['kind'], string]> = [['rental', 'Rentals'], ['account', 'Accounts'], ['lead', 'Leads'], ['claim', 'Claims'], ['listing', 'Listings']];
const stateOf = (h: Hit) => (!h.status ? '' : h.kind === 'lead' ? sayState(LEAD_STATE, h.status) : h.kind === 'claim' ? CLAIM_STATE[h.status] ?? h.status : STATUS_WORDS[h.status] ?? h.status);
// One search over the desks this person opens (app.d_desk_search). The menu's box finds a page; a name or a number comes here.
export default async function DeskSearch({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireStaff('/staff/search');
  const q = String((await searchParams).q ?? '').trim().slice(0, 60);
  const hits = q.length > 1 ? await asStaff<Hit[]>('staff_read', 'desk_search', { q }) : [];
  return (
    <>
      <h1>Search</h1>
      <form className="toolbar" action="/staff/search" method="get" role="search"><label className="field"><span>A number, a name, an email or the end of a phone number</span><input type="search" name="q" defaultValue={q} maxLength={60} autoComplete="off" /></label><button className="btn btn--primary">Search</button></form>
      {KINDS.map(([k, title]) => { const rows = hits.filter((h) => h.kind === k); return rows.length ? <section key={k} className="card" style={{ marginBottom: 12 }} data-testid={`found-${k}`}><h2 className="h3" style={{ marginTop: 0 }}>{title}</h2>
        <ul className="thread">{rows.map((h, i) => <li key={i}><Link href={h.url}>{h.title}</Link>{h.status ? <> <span className="badge">{stateOf(h)}</span></> : null}{h.detail ? <><br /><span className="small muted">{h.detail}</span></> : null}</li>)}</ul></section> : null; })}
      {q.length > 1 && !hits.length ? <p className="muted" role="status">Nothing you may open matches &ldquo;{q}&rdquo;.</p> : null}
    </>
  );
}
