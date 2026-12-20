import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { Form } from '@/features/forms/Form';
import { api } from '@/lib/db/repo';
import { dayRange, when } from '@/lib/format';
import { requireAccount } from '@/server/account';
import { answerLead } from '@/server/actions/sourcing';

// REQ-105: the leads dashboard. A rental business (or any lister) sees every request for its items, newest first, and
// answers the ones from Ajar's directory here; a renter sees each item asked for them, step by step, until someone answers.
export const metadata = privateMeta('Leads');
export const dynamic = 'force-dynamic';
interface To { id: string; status: string; title: string; start_date: string; end_date: string; renter_first: string; message: string | null; created_at: string; request_id: string | null; can_answer: boolean }
interface From { id: string; status: string; hop: number; title: string; start_date: string; end_date: string; note: string | null; created_at: string; request_id: string | null }
interface L { business: { name: string; claimed: boolean; items: number } | null; to_me: To[]; from_me: From[] }
const WORD: Record<string, string> = { waiting: 'Waiting for an answer', answered: 'Answered', passed: 'No answer yet, a similar item was asked', declined: 'Not available', stopped: 'Closed' };
export default async function Leads({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  const [a, sp] = await Promise.all([requireAccount('/account/leads'), searchParams]);
  const l = await api<L>('leads_mine', { account_id: a.id });
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <p><Link href="/account">Back to my account</Link></p>
      <h1>Leads</h1>
      {sp.sent ? <p className="notice" role="status">Sent. If nobody answers soon, we ask about a similar item nearby and tell you each time.</p> : null}
      {l.business ? <p className="muted">{l.business.name}: {l.business.items} kinds of item on Ajar. Requests are free and come straight to this page; we email you each time one comes in.</p> : null}
      <h2>Requests for your items</h2>
      {l.to_me.length ? <ul className="updates" data-testid="leads-to-me">{l.to_me.map((x) => (
        <li key={x.id}><small>{when(x.created_at)} · {WORD[x.status] ?? x.status}</small>
          <strong>{x.request_id ? <Link href={`/account/requests/${x.request_id}`}>{x.title}</Link> : x.title}</strong>
          <span className="small muted">{x.renter_first}, {dayRange(x.start_date, x.end_date)}{x.message ? `: ${x.message}` : ''}</span>
          {x.can_answer ? <div className="row">
            <Form action={answerLead} submit="Yes, I can" variant="sm"><input type="hidden" name="id" value={x.id} /><input type="hidden" name="action" value="yes" />
              <label className="field"><span>Note to the renter (optional)</span><input name="note" maxLength={2000} /><small>Phone numbers and emails are hidden.</small></label></Form>
            <Form action={answerLead} submit="Not available" variant="ghost sm"><input type="hidden" name="id" value={x.id} /><input type="hidden" name="action" value="no" /></Form>
          </div> : null}
        </li>))}</ul> : <p className="muted">No requests yet. They appear here as soon as a renter asks.</p>}
      <h2>What you asked for</h2>
      {l.from_me.length ? <ul className="updates" data-testid="leads-from-me">{l.from_me.map((x) => (
        <li key={x.id}><small>{when(x.created_at)} · {x.hop ? `Step ${x.hop + 1}` : 'First ask'} · {WORD[x.status] ?? x.status}</small>
          <strong>{x.request_id ? <Link href={`/account/requests/${x.request_id}`}>{x.title}</Link> : x.title}</strong>
          <span className="small muted">{dayRange(x.start_date, x.end_date)}{x.note ? `: ${x.note}` : ''}</span></li>))}</ul> : <p className="muted">Nothing yet. <Link href="/rent">Find something to rent</Link>.</p>}
    </div>
  );
}
