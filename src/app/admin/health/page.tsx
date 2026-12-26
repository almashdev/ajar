import { asStaff } from '@/server/staff';
import { Table } from '@/features/staff/ui';
import { when } from '@/lib/format';
import { feedLine, type FeedState } from '@/features/supply/items';

// Site health for Admin: what is wrong right now (each problem emails the admins once, and once more when it clears),
// the minute jobs with their last run, and the email queue.
interface H { problems: Array<{ code: string; detail: string; since: string }>; jobs: Array<{ name: string; last_ok_at: string | null; last_fail_at: string | null; fails: number; last_error: string | null; did: number; last_did_at: string | null }>;
  outbox: { queued: number; failed_24h: number; sent_24h: number }; schema: number; addresses: number; maps: { today: number; cap: number }; feeds: FeedState[] }
export default async function Health() {
  const h = await asStaff<H>('admin_read', 'site_health');
  return (
    <>
      <h1>Site health</h1>
      {h.problems.length ? <div className="note bad" role="alert"><strong>Needs attention</strong><ul>{h.problems.map((p) => <li key={p.code}>{p.detail} (since {when(p.since)})</li>)}</ul></div> : <p className="note ok" role="status">Every check passes.</p>}
      <h2>Jobs</h2>
      <Table head={['Job', 'Last success', 'Last did work', 'Failures in a row', 'Last failure']} empty="No job has reported yet. The first tick fills this in."
        rows={h.jobs.map((j) => [j.name.replace(/_/g, ' '), j.last_ok_at ? when(j.last_ok_at) : 'Never', j.last_did_at ? `${when(j.last_did_at)}${j.did ? `: ${j.did} just now` : ''}` : 'Nothing to do yet', j.fails, j.last_fail_at ? `${when(j.last_fail_at)}${j.last_error ? `: ${j.last_error}` : ''}` : 'None'])} />
      <h2>Lists from other sites</h2>
      <ul data-testid="feeds">{h.feeds.map((f) => <li key={f.home}>{feedLine(f, when)}</li>)}</ul>
      <h2>Email</h2>
      <p>{h.outbox.queued} waiting, {h.outbox.sent_24h} sent and {h.outbox.failed_24h} failed in the last day.</p>
      <h2>Data</h2>
      <p>Database schema {String(h.schema).padStart(4, '0')}. Address database: {h.addresses > 0 ? `${h.addresses} addresses loaded` : 'not loaded yet (listers type the pickup address by hand)'}. Map loads today: {h.maps.today} of {h.maps.cap}; above the cap the search page shows the list only.</p>
    </>
  );
}
