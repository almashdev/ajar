import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { day } from '@/lib/format';
import { requireAccount } from '@/server/account';
import { Form } from '@/features/forms/Form';
import { memberBlock, privacyAsk, privacyWithdraw } from '@/server/actions/trust';

// My privacy (YP-19): ask for a copy of my data or for deletion, see where each request is, download the copy.
export const metadata = privateMeta('My privacy');
interface R { id: string; kind: 'export' | 'delete'; status: string; due_at: string; created_at: string; done_at: string | null; note: string | null; link_live: boolean; link_until: string | null }
const STATE: Record<string, string> = { open: 'Being prepared', done: 'Done', declined: 'Declined', withdrawn: 'Withdrawn' };
export default async function MyPrivacy({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const [a, sp] = await Promise.all([requireAccount('/account/privacy'), searchParams]);
  const [m, blocks] = await Promise.all([api<{ requests: R[]; open_rentals: number }>('privacy_mine', { account_id: a.id }), api<Array<{ id: string; first: string; shop: string | null; at: string }>>('member_blocks', { account_id: a.id })]);
  const open = (k: string) => m.requests.some((r) => r.kind === k && r.status === 'open');
  return (
    <div className="wrap narrow acct-page">
      <h1>My privacy</h1>
      <p>You can ask for a copy of everything Ajar holds about you, or for your account to be deleted. We answer within 30 days, and we email you at each step. Read how we handle data in our <Link href="/privacy">privacy policy</Link>.</p>
      <div className="grid2">
        <div className="card stack"><h2 style={{ margin: 0 }}>A copy of my data</h2><p className="small">Your profile, listings, rentals, your own messages, reviews you wrote, saved listings and your contact choices, as files in one ZIP.</p>
          {open('export') ? <p className="badge">Asked, being prepared</p> : <Form action={privacyAsk} submit="Ask for my data" busyText="Asking" testId="privacy-export"><input type="hidden" name="kind" value="export" /></Form>}</div>
        <div className="card stack"><h2 style={{ margin: 0 }}>Delete my account</h2><p className="small">Your profile, listings, messages and personal details are removed. Payment records the law asks us to keep stay, without your name.{m.open_rentals ? ` You have ${m.open_rentals} open ${m.open_rentals === 1 ? 'rental' : 'rentals'}: they finish first.` : ''}</p>
          {open('delete') ? <p className="badge">Asked</p> : <Form action={privacyAsk} submit="Ask to delete my account" variant="ghost" busyText="Asking" confirm="Ask to delete your account? You can withdraw until it is done." testId="privacy-delete">
            <input type="hidden" name="kind" value="delete" /><label className="field"><span>Anything you want us to know (optional)</span><input name="note" maxLength={500} /></label></Form>}</div>
      </div>
      <h2 id="blocked">Members I blocked</h2>
      {blocks.length ? <ul className="thread" data-testid="blocked">{blocks.map((x) => <li key={x.id} className="row" style={{ justifyContent: 'space-between' }}><span>{x.shop ?? x.first} <small className="muted">since {day(x.at)}</small></span>
        <Form action={memberBlock} submit="Unblock" variant="ghost sm" className=""><input type="hidden" name="undo" value={x.id} /></Form></li>)}</ul>
        : <p className="muted">Nobody. You can block a member on the page of a rent request, a listing or a shop.</p>}
      <h2>My requests</h2>
      {m.requests.length ? <ul className="thread" data-testid="privacy-requests">{m.requests.map((r) => (
        <li key={r.id}><small>{r.kind === 'export' ? 'Copy of my data' : 'Delete my account'} · asked {day(r.created_at)} · {STATE[r.status] ?? r.status}{r.status === 'open' ? `, due by ${day(r.due_at)}` : ''}</small>
          {r.status === 'declined' && r.note ? <p className="small">{r.note}</p> : null}
          {r.kind === 'export' && r.link_live && sp.t ? <p><a className="btn btn--primary btn--sm sm" href={`/account/privacy/${r.id}/download.zip?t=${encodeURIComponent(sp.t)}`} download>Download my data</a> <span className="small muted">Works until {day(String(r.link_until))}.</span></p> : null}
          {r.kind === 'export' && r.link_live && !sp.t ? <p className="small muted">Use the link in the email we sent you to download it.</p> : null}
          {r.status === 'open' ? <Form action={privacyWithdraw} submit="Withdraw" variant="ghost sm" className=""><input type="hidden" name="id" value={r.id} /></Form> : null}</li>))}</ul> : <p className="muted">No requests yet.</p>}
    </div>
  );
}
