import Link from 'next/link';
import { notFound } from 'next/navigation';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { api } from '@/lib/db/repo';
import { when } from '@/lib/format';
import { Page } from '@/features/site/Page';
import { Form } from '@/features/forms/Form';
import { CALL_TOPICS } from '@/features/leads/names';
import { cancelCall } from '@/server/actions/call-booking';

// One booked call, opened from our email: the time, the calendar file and the cancel button. No name and no number.
export const dynamic = 'force-dynamic';
export const metadata = pageMeta(SITE, { title: 'Your booked call with Ajar', description: 'See the time of your call with the Ajar team, add it to your calendar or cancel it.', path: '/book-a-call', noindex: true });
export interface Booked { id: string; starts_at: string; ends_at: string; topic: string; status: 'booked' | 'cancelled'; over: boolean }
export default async function BookedCall({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, m = /^[0-9a-f-]{36}$/.test(id) ? await api<Booked | null>('meeting', { id }) : null;
  if (!m) notFound();
  const on = m.status === 'booked' && !m.over;
  return (
    <Page title={m.status === 'cancelled' ? 'This call is cancelled' : m.over ? 'This call is over' : 'Your call is booked'} path="/book-a-call" parent={['Book a call', '/book-a-call']} lead={on ? 'A person on our team calls the number you gave.' : undefined}>
      <div className="card stack"><dl className="kv"><dt>When</dt><dd>{when(m.starts_at)}, Toronto time</dd><dt>About</dt><dd>{CALL_TOPICS[m.topic]}</dd></dl>
        {on ? <><p className="row"><a className="btn btn--ghost ghost" href={`/book-a-call/${m.id}/calendar.ics`}>Add it to my calendar</a></p>
          <Form action={cancelCall} submit="Cancel the call" variant="ghost" confirm="Cancel this call?" testId="cancel-call"><input type="hidden" name="id" value={m.id} /></Form>
          <p className="small muted">We also sent you an email with the link to this page.</p></> : <p className="row"><Link className="btn btn--primary" href="/book-a-call">Choose another time</Link></p>}</div>
    </Page>
  );
}
