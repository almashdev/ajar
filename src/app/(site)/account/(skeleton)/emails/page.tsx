import { stop } from '@almash/kit/time';
import { privateMeta } from '@/features/account/AuthShell';
import { Form } from '@/features/forms/Form';
import type { Emails } from '@/features/people/words';
import { api } from '@/lib/db/repo';
import { day } from '@/lib/format';
import { emailAsk, emailRemove } from '@/server/actions/people';
import { requireAccount } from '@/server/account';

// The addresses a member signs in with, and the one way to change them or to join a second account: a link to the other address,
// opened by somebody who is signed in here, proves both (0291).
export const metadata = privateMeta('Sign-in addresses');
export default async function SignInAddresses() {
  const a = await requireAccount('/account/emails'), e = await api<Emails>('emails', { account_id: a.id });
  return (
    <div className="wrap narrow acct-page">
      <h1>Sign-in addresses</h1>
      <p className="muted">Each address here signs you in to this account. We write to the first one.</p>
      <ul className="stack" style={{ listStyle: 'none', padding: 0 }} data-testid="addresses">
        <li className="card"><strong style={{ overflowWrap: 'anywhere' }}>{e.main}</strong><br /><span className="small muted">Your main address{e.verified ? '' : ', not confirmed yet'}</span></li>
        {e.others.map((x) => <li key={x.email} className="card stack"><span><strong style={{ overflowWrap: 'anywhere' }}>{x.email}</strong><br /><span className="small muted">Also signs you in, since {stop(day(x.added_at))}{x.removable ? '' : ` You can remove it from ${stop(day(x.remove_from))}`}</span></span>
          {x.removable ? <Form action={emailRemove} submit="Remove" variant="ghost sm" className="" confirm={`Stop signing in with ${x.email}?`}><input type="hidden" name="email" value={x.email} /></Form> : null}</li>)}
      </ul>
      <section className="card stack" aria-labelledby="add-h"><h2 id="add-h" style={{ marginTop: 0 }}>Change my address, or join two accounts</h2>
        {!e.verified ? <p>Confirm {e.main} first: press the button in the email we sent you.</p> : a.acting ? <p>Only the member can do this.</p> : <>
          <p className="small muted">Enter the other address. We send a link to it. When you open the link you choose: sign in with it from now on, keep both, or, when it has an account of its own, join that account with this one.</p>
          <Form action={emailAsk} submit="Send the link" testId="email-ask">
            <label className="field"><span>The other email address</span><input type="email" name="email" required maxLength={200} autoComplete="off" /></label>
            {e.has_password ? <label className="field"><span>The password of this account</span><input type="password" name="password" required maxLength={200} autoComplete="current-password" /></label> : null}
          </Form></>}
      </section>
    </div>
  );
}
