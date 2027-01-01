import { asStaff, requireAdmin } from '@/server/staff';
import { Do } from '@/features/staff/ui';
import { todayIso } from '@/lib/dates';
import { day, when } from '@/lib/format';

// "We've updated our terms": publish a short notice; each member or staff member sees it once as a pop-up with one
// button, and pressing it is logged. The count shows how many have seen it.
interface N { id: number; audience: string; title: string; summary: string; url: string; published_at: string; starts_on: string | null; by: string | null; acks: number }
const WHO: Record<string, string> = { all: 'Members and staff', member: 'Members', staff: 'Staff' };
export const metadata = { title: 'Terms notices' };
export default async function TermsNoticesPage() {
  await requireAdmin('/admin/terms');
  const v = await asStaff<{ rows: N[] }>('admin_read', 'terms_notices');
  const today = todayIso();
  return (<>
    <h1>Terms notices</h1>
    <p className="muted">Use this when the terms, the privacy policy or the rental terms change. People who joined after a notice are not asked.</p>
    <Do name="terms_publish" label="Publish the notice" confirm="Show this notice to everyone it is for? It cannot be taken back." done="Published. Each person sees it once.">
      <label className="field"><span>Title</span><input name="title" defaultValue="We've updated our terms" minLength={5} maxLength={120} required /></label>
      <label className="field"><span>What changed, in a sentence or two</span><textarea name="summary" minLength={20} maxLength={1000} required /></label>
      <div className="grid2"><label className="field"><span>For</span><select name="audience" defaultValue="all">{Object.entries(WHO).map(([k, w]) => <option key={k} value={k}>{w}</option>)}</select></label>
        <label className="field"><span>Starts on (listers get this by email)</span><input type="date" name="from" min={today} /></label>
        <label className="field"><span>Page with the full text</span><input name="url" defaultValue="/terms" pattern="\/[a-z0-9\/_\-]*" required /></label></div></Do>
    <h2>Published</h2>
    {v.rows.length === 0 ? <p className="muted">No notice has been published.</p> : <ul className="thread">{v.rows.map((n) => (
      <li key={n.id}><small>{when(n.published_at)} · {WHO[n.audience] ?? n.audience}{n.by ? ` · ${n.by}` : ''}{n.starts_on ? ` · starts ${day(n.starts_on)}` : ''}</small><p><strong>{n.title}</strong> ({n.url})<br />{n.summary}</p><p className="small muted">Seen and confirmed by {n.acks}</p></li>))}</ul>}
  </>);
}
