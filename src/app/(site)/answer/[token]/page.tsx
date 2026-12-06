import Link from 'next/link';
import { AuthShell, privateMeta } from '@/features/account/AuthShell';
import { Form } from '@/features/forms/Form';
import { api } from '@/lib/db/repo';
import { dayRange, money, plural } from '@/lib/format';
import { answerByToken } from '@/server/actions/request';

// The lister answers from the email. The link opens this page; the answer is sent only when the lister presses the
// button (so a mail scanner that opens links never answers for them).
export const metadata = privateMeta('Answer a rent request');
interface Peek { number: string; title: string; start_date: string; end_date: string; days: number; subtotal_cents: number; currency: string; other_first: string }
export default async function Answer({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ do?: string }> }) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  const r = await api<Peek | null>('request_token_peek', { token });
  if (!r) return <AuthShell title="This link is no longer active"><p>The request was already answered, or the link has expired.</p><p><Link className="btn btn--primary" href="/account">Open my account</Link></p></AuthShell>;
  const act = sp.do === 'decline' ? 'decline' : sp.do === 'needs_info' ? 'needs_info' : 'accept';
  const words = { accept: ['Accept this request', 'Yes, accept'], decline: ['Decline this request', 'Decline'], needs_info: ['Ask the renter a question', 'Send my question'] }[act] as [string, string];
  return (
    <AuthShell title={words[0]} lead={`${r.other_first} wants to rent "${r.title}".`}>
      <dl className="kv"><dt>Days</dt><dd>{dayRange(r.start_date, r.end_date)} ({plural(r.days, 'day')})</dd><dt>Rental</dt><dd>{money(r.subtotal_cents, r.currency)}</dd><dt>Request</dt><dd>{r.number}</dd></dl>
      <Form action={answerByToken} submit={words[1]} variant={act === 'decline' ? 'ghost' : ''} testId="answer-form">
        <input type="hidden" name="token" value={token} /><input type="hidden" name="action" value={act} />
        <label className="field"><span>{act === 'needs_info' ? 'Your question' : 'Note to the renter (optional)'}</span><textarea name="note" maxLength={2000} required={act === 'needs_info'} /><small>Phone numbers and emails are hidden.</small></label>
      </Form>
      <p className="small row">{(['accept', 'decline', 'needs_info'] as const).filter((x) => x !== act).map((x) => <Link key={x} href={`/answer/${token}?do=${x}`}>{x === 'accept' ? 'Accept instead' : x === 'decline' ? 'Decline instead' : 'Ask a question instead'}</Link>)}</p>
    </AuthShell>
  );
}
