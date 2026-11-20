import Link from 'next/link';
import { asStaff, requireStaff } from '@/server/staff';
import { Do } from '@/features/staff/ui';
import { day } from '@/lib/format';
import { appUrl } from '@/lib/env';

// The social content plan: next month's posts are written for each channel on the 20th and wait here. Marketing (or
// an Admin) reads, edits and approves; a post is marked as posted only after approval, with its link.
interface P { id: string; channel: string; day: string; theme: string; caption: string; path: string | null; status: string; by: string | null; posted_url: string | null }
interface V { month: string; months: string[]; counts: Record<string, number>; rows: P[] }
const STATE: Record<string, [string, string]> = { draft: ['To approve', 'warn'], approved: ['Approved', 'ok'], rejected: ['Not used', 'bad'], posted: ['Posted', 'ok'] };
const CHANNEL: Record<string, string> = { instagram: 'Instagram', tiktok: 'TikTok', facebook: 'Facebook', x: 'X', linkedin: 'LinkedIn' };
const monthName = (m: string) => new Date(`${m}T12:00:00Z`).toLocaleDateString('en-CA', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export default async function SocialPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const st = await requireStaff('/staff/social');
  const sp = await searchParams;
  if (st.role !== 'admin' && st.role !== 'marketing') return <><h1>Social plan</h1><p className="muted">The social plan is kept by Marketing and Admins.</p></>;
  const v = await asStaff<V>('staff_read', 'social', /^\d{4}-\d{2}-\d{2}$/.test(sp.month ?? '') ? { month: sp.month } : {});
  const drafts = v.rows.filter((r) => r.status === 'draft');
  return (<>
    <h1>Social plan: {monthName(v.month)}</h1>
    <ul className="stats"><li><strong>{v.counts.draft ?? 0}</strong> to approve</li><li><strong>{v.counts.approved ?? 0}</strong> approved</li><li><strong>{v.counts.posted ?? 0}</strong> posted</li></ul>
    {v.months.length > 1 ? <ul className="chips">{v.months.map((m) => <li key={m}><Link href={`/staff/social?month=${m}`} aria-current={m === v.month ? 'page' : undefined}>{monthName(m)}</Link></li>)}</ul> : null}
    {v.rows.length === 0 ? <p className="muted">No plan for this month yet. Next month's plan is written on the 20th and you get an email and a task when it is ready.</p> : null}
    {drafts.length > 1 ? <Do name="social_decide" values={{ id: drafts[0]!.id, do: 'approve_all' }} label={`Approve all ${drafts.length} drafts`} confirm={`Approve all ${drafts.length} drafts for ${monthName(v.month)} as written?`} done="Approved." /> : null}
    <div className="stack" style={{ marginTop: 16 }}>{v.rows.map((r) => (
      <section key={r.id} className="card stack" data-testid="social-post">
        <p style={{ margin: 0 }}><strong>{day(r.day)}</strong> · {CHANNEL[r.channel] ?? r.channel} · {r.theme} <span className={`badge ${STATE[r.status]?.[1] ?? ''}`}>{STATE[r.status]?.[0] ?? r.status}</span>{r.by ? <span className="small muted"> by {r.by}</span> : null}</p>
        {r.status === 'posted' ? <p style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{r.caption}</p> : (
          <Do name="social_decide" values={{ id: r.id, do: 'save' }} label="Save the edit" variant="ghost sm" done="Saved as a draft: approve it again.">
            <label className="field"><span>Caption</span><textarea name="caption" defaultValue={r.caption} minLength={10} maxLength={2200} rows={4} /></label></Do>)}
        {r.path ? <p className="small muted" style={{ overflowWrap: 'anywhere' }}>Link: {appUrl()}{r.path}</p> : null}
        {r.posted_url ? <p className="small"><a href={r.posted_url} rel="noreferrer noopener" target="_blank">See the post</a></p> : null}
        <div className="row">
          {r.status === 'draft' || r.status === 'rejected' ? <Do name="social_decide" values={{ id: r.id, do: 'approve' }} label="Approve" done="Approved." /> : null}
          {r.status === 'draft' || r.status === 'approved' ? <Do name="social_decide" values={{ id: r.id, do: 'reject' }} label="Do not use" variant="ghost sm" done="Set aside." /> : null}
        </div>
        {r.status === 'approved' ? <Do name="social_decide" values={{ id: r.id, do: 'posted' }} label="Mark as posted" variant="ghost sm" done="Marked as posted.">
          <label className="field"><span>Link to the post (optional)</span><input type="url" name="url" placeholder="https://" maxLength={300} /></label></Do> : null}
      </section>))}</div>
  </>);
}
