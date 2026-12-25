import Link from 'next/link';
import { redirect } from 'next/navigation';
import { aiAvailable } from '@almash/kit/ai';
import { asStaff, requireStaff } from '@/server/staff';
import { Do } from '@/features/staff/ui';
import { Form } from '@/features/forms/Form';
import { draftWithAi } from '@/server/actions/page-refresh';
import { env } from '@/lib/env';
import { endSentence, when } from '@/lib/format';
import { reasonText, type RefreshOne } from '@/features/seo/refresh';

// Written pages worth a refresh (platform REQ-110). The daily Search Console sync lists a page that slips, with the reason; a person
// (or the AI writer, when one is set up) drafts the new text, and only a person's Approve changes the site.
export interface Refresh { connected: boolean; last_sync_at: string | null; on: boolean; one: RefreshOne | null;
  queue: Array<{ id: string; path: string; title: string; reason: string; status: string; clicks: number; impressions: number; position: number | null; changed_at: string }>;
  pages: Array<{ id: string; path: string; title: string; changed_at: string; clicks: number; open: boolean }> }
export default async function PageRefresh({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const st = await requireStaff('/staff/page-refresh');
  if (st.role !== 'admin' && st.role !== 'marketing') redirect('/staff');
  const { id } = await searchParams;
  const d = await asStaff<Refresh>('staff_read', 'page_refresh', id && /^[0-9a-z-]{1,40}$/.test(id) ? { id } : {});
  const o = d.one, ai = aiAvailable(env);
  if (o) {
    const t = o.draft ?? o.now;
    return (
      <>
        <p><Link href="/staff/page-refresh">Back to the list</Link></p>
        <h1>{o.now.title}</h1>
        <p><span className="badge">{reasonText(o.reason)}</span> <span className="muted">Last changed {endSentence(when(o.changed_at))} <Link href={o.path}>Open the page</Link></span></p>
        {o.queries.length ? <details className="card"><summary>Searches that show it ({o.queries.length})</summary><ul>{o.queries.slice(0, 20).map((x) => <li key={x.query}>{x.query}</li>)}</ul></details> : null}
        <details className="card"><summary>What is true today (check the text against this)</summary><ul>{Object.entries(o.facts).map(([k, v]) => <li key={k}>{k}: <b>{String(v)}</b></li>)}{o.categories?.length ? <li>Categories ({o.categories.length}): {o.categories.join(', ')}</li> : null}</ul></details>
        {ai ? <div className="card"><h2>Draft</h2><p className="muted small">The AI writer uses only the page&rsquo;s text and the facts above. It never publishes.</p><Form action={draftWithAi} submit={o.draft ? 'Write a new draft' : 'Write a draft'} variant="ghost sm" className="" busyText="Writing"><input type="hidden" name="id" value={o.id} /></Form></div>
          : <p className="note">No AI writer is set up on this server. Correct the text yourself; it works the same way.</p>}
        <div className="card"><h2>{o.draft ? `Draft by ${o.draft_by === 'ai' ? 'the AI writer, not checked yet' : 'a person'}` : 'The text now'}</h2>
          <Do key={o.drafted_at ?? 'now'} name="page_refresh_do" values={{ id: o.id }} label="Continue" done="Saved.">
            <label className="field"><span>Title</span><input name="title" required minLength={3} maxLength={140} defaultValue={t.title} /></label>
            <label className="field"><span>Text (## heading, - list, [words](/page) link)</span><textarea name="body" required rows={18} defaultValue={t.body} /></label>
            <label className="field"><span>Search title (20 to 60 characters)</span><input name="meta_title" required minLength={20} maxLength={60} defaultValue={t.meta_title} /></label>
            <label className="field"><span>Search description (70 to 160 characters)</span><textarea name="meta_description" required rows={3} minLength={70} maxLength={160} defaultValue={t.meta_description} /></label>
            <fieldset className="field"><legend>What to do</legend>
              <label><input type="radio" name="do" value="draft" defaultChecked /> Keep it as a draft</label><br />
              <label><input type="radio" name="do" value="approve" /> Approve and publish it now</label></fieldset>
          </Do></div>
        {o.draft ? <details className="card"><summary>The text on the site now</summary><p><b>{o.now.title}</b></p><p style={{ whiteSpace: 'pre-wrap' }}>{o.now.body}</p></details> : null}
        <Do name="page_refresh_do" values={{ id: o.id, do: 'drop' }} label="Take it off the list" variant="ghost sm" done="Off the list for 60 days." />
      </>
    );
  }
  return (
    <>
      <h1>Pages to refresh</h1>
      <p className="muted">Posts and pages that slip in Google or have gone stale. Correct what is out of date; a new date alone does not help.</p>
      {!d.connected ? <p className="note">Search Console is not connected, so nothing is added by itself yet. You can still pick a page below.</p> : !d.on ? <p className="note">The daily list is switched off in Settings.</p> : <p className="muted small">{d.last_sync_at ? `Google's figures last read ${endSentence(when(d.last_sync_at))}` : 'Waiting for the first figures.'}</p>}
      <h2>To do ({d.queue.length})</h2>
      {d.queue.length ? <ul className="linkrows" data-testid="refresh-queue">{d.queue.map((q) => <li key={q.id}><Link href={`/staff/page-refresh?id=${q.id}`}><b>{q.title}</b><span className="small muted">{q.status === 'drafted' ? 'Draft waiting for approval · ' : ''}{reasonText(q.reason)} · {q.clicks} clicks · changed {when(q.changed_at)}</span></Link></li>)}</ul> : <p className="muted">Nothing needs a refresh right now.</p>}
      <h2>Every written page, longest unchanged first</h2>
      {d.pages.length ? d.pages.map((p) => <details key={p.id} className="card"><summary>{p.title} · {when(p.changed_at)}</summary><p className="small"><Link href={p.path}>{p.path}</Link>{p.clicks ? ` · ${p.clicks} clicks` : ''}</p>
        {p.open ? <p className="muted">Already on the list.</p> : <Do name="page_refresh_do" values={{ id: p.id, do: 'add' }} label="Add to the list" done="Added." />}</details>) : <p className="muted">No posts or pages yet. An Admin writes them in Pages, blog and FAQ.</p>}
    </>
  );
}
