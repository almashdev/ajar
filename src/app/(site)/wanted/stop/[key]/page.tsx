import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AuthShell, privateMeta } from '@/features/account/AuthShell';
import { Form } from '@/features/forms/Form';
import { api } from '@/lib/db/repo';
import { wantedStop } from '@/server/actions/wanted';

// The link in every wanted email: one tap stops it, one tap starts it again. Opening the page changes nothing, because
// mail programs open links by themselves; their own unsubscribe button posts to /api/wanted/stop.
export const metadata = privateMeta('Your request');
export const dynamic = 'force-dynamic';
export default async function Stop({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const q = /^[0-9a-f-]{36}$/.test(key) ? await api<{ title: string; number: string; status: string; can_start: boolean } | null>('wanted_stop', { key }) : null;
  if (!q) notFound();
  const open = q.status === 'open';
  return (
    <AuthShell title={open ? 'Stop this request?' : 'This request is closed'} lead={`${q.number}: ${q.title}`}>
      {open ? <p>We are watching for a match. Found one already, or changed your mind?</p> : <p>We no longer watch for this and send no more email about it.</p>}
      {open || q.can_start ? <Form key={q.status} action={wantedStop} submit={open ? 'Stop the emails' : 'Start again'} variant={open ? '' : 'ghost'} testId="wanted-stop"><input type="hidden" name="key" value={key} /><input type="hidden" name="do" value={open ? 'stop' : 'start'} /></Form> : null}
      <p className="small"><Link href="/shops">Rental shops you can ask</Link></p>
    </AuthShell>
  );
}
