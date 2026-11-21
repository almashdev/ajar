import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { when } from '@/lib/format';
import { requireAccount } from '@/server/account';

// Every email Ajar sends a member is also an update here, newest first. Opening the page marks them read.
export const metadata = privateMeta('Updates');
export const dynamic = 'force-dynamic';
interface U { rows: Array<{ id: string; title: string; body: string | null; url: string | null; at: string; new: boolean }>; unread: number }
export default async function Updates() {
  const a = await requireAccount('/account/updates');
  const u = await api<U>('updates', { account_id: a.id, limit: 50, mark_read: !a.acting });
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <p><Link href="/account">Back to my account</Link></p>
      <h1>Updates</h1>
      <p className="muted">Everything we emailed you about your rentals, listings and payments. Urgent ones, like a cancelled rental, also come by text.</p>
      {u.rows.length ? <ul className="updates" data-testid="updates">{u.rows.map((x) => (
        <li key={x.id} className={x.new ? 'new' : ''}><small>{when(x.at)}{x.new ? ' · new' : ''}</small><strong>{x.url ? <Link href={x.url}>{x.title}</Link> : x.title}</strong>{x.body ? <span className="small muted">{x.body}</span> : null}</li>
      ))}</ul> : <p className="muted">No updates yet. They appear here as soon as something happens on your account.</p>}
    </div>
  );
}
