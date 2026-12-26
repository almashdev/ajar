import Link from 'next/link';
import { redirect } from 'next/navigation';
import { asStaff, requireStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { endSentence, when } from '@/lib/format';
import { gscMode } from '@/integrations/gsc';

// Search Console for Marketing and Admin: how the site does in Google search, read once a day by the site itself.
// Only an Admin connects or disconnects it.
interface G { status: string; account_email: string | null; property: string | null; last_sync_at: string | null; last_error: string | null; window_start: string | null; window_end: string | null; clicks: number; impressions: number; ctr: number | null; position: number | null;
  sitemap_at: string | null; sitemap_error: string | null; pages: Array<{ path: string; clicks: number; impressions: number; ctr: number | null; position: number | null }>; queries: Array<{ query: string; clicks: number; impressions: number }>; coverage: Record<string, number> }
const WHY: Record<string, string> = { keys: 'The Google sign-in keys are not set on the server yet (owner step: Connect Search Console).', state: 'That sign-in attempt expired. Try again.', declined: 'Google did not approve the connection.', scope: 'Search Console access was not ticked on the Google screen. Try again and leave it ticked.', failed: 'The connection could not be saved. Try again.' };
const pct = (n: number | null) => (n === null ? '' : `${(Number(n) * 100).toFixed(1)}%`);
export default async function SearchConsole({ searchParams }: { searchParams: Promise<{ e?: string; ok?: string }> }) {
  const staff = await requireStaff('/staff/search-console');
  if (staff.role !== 'admin' && staff.role !== 'marketing') redirect('/staff');
  const [g, sp] = await Promise.all([asStaff<G>('staff_read', 'search_console'), searchParams]);
  const mode = gscMode();
  return (
    <>
      <h1>Search Console</h1>
      {sp.e ? <p className="note bad" role="alert">{(Object.hasOwn(WHY, sp.e) && WHY[sp.e]) || 'That did not work.'}</p> : null}
      {sp.ok ? <p className="note ok" role="status">Connected. The first figures arrive with the next sync, within the hour.</p> : null}
      {g.status === 'not_connected' ? (
        <div className="card"><p>Not connected yet. Once connected, the site reads search figures once a day and submits the sitemap by itself.</p>
          {staff.role === 'admin' ? <p><a className="btn btn--primary" href="/api/google/search-console/start">Connect Search Console</a>{mode === 'fake' ? <span className="small muted"> Test mode: sample figures, no Google account needed.</span> : null}</p> : <p className="muted">An Admin connects it.</p>}</div>
      ) : (
        <>
          <p className="muted">{g.account_email ? `Connected as ${g.account_email}. ` : ''}{g.last_sync_at ? `Last read ${when(g.last_sync_at)}, for ${g.window_start} to ${g.window_end}.` : 'Waiting for the first sync.'}{g.sitemap_at ? ` Sitemap submitted ${endSentence(when(g.sitemap_at))}` : ''}</p>
          {g.last_error ? <p className="note bad" role="alert">{g.last_error}</p> : null}
          <ul className="stats"><li><strong>{g.clicks}</strong> clicks</li><li><strong>{g.impressions}</strong> times shown</li><li><strong>{pct(g.ctr)}</strong> click rate</li><li><strong>{g.position === null ? '' : Number(g.position).toFixed(1)}</strong> average position</li></ul>
          <h2>Pages</h2>
          <Table head={['Page', 'Clicks', 'Shown', 'Click rate', 'Position']} empty="No pages with figures yet." rows={g.pages.map((p) => [p.path, p.clicks, p.impressions, pct(p.ctr), p.position === null ? '' : Number(p.position).toFixed(1)])} />
          <p className="small"><Link href="/staff/page-refresh">Pages to refresh</Link> lists the written ones that slip.</p>
          <h2>Searches</h2>
          <Table head={['Search', 'Clicks', 'Shown']} empty="No searches with figures yet." rows={g.queries.map((q) => [q.query, q.clicks, q.impressions])} />
          <h2>Index coverage (pages inspected)</h2>
          <p>{Object.keys(g.coverage).length ? Object.entries(g.coverage).map(([k, n]) => `${k}: ${n}`).join(' · ') : 'No pages inspected yet.'}</p>
          {staff.role === 'admin' ? <Do name="gsc_disconnect" label="Disconnect Search Console" variant="danger sm" confirm="Disconnect Search Console?" done="Disconnected." /> : null}
        </>
      )}
    </>
  );
}
