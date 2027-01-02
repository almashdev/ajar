import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { Form } from '@/features/forms/Form';
import { hasLine, type EmailLook } from '@/features/people/words';
import { api } from '@/lib/db/repo';
import { day } from '@/lib/format';
import { sha256 } from '@almash/kit/src/auth/crypto.ts';
import { emailUse } from '@/server/actions/people';
import { requireAccount } from '@/server/account';

// Where the link to another address leads (0291). Opening it changes nothing (mail programs open links): a button does.
export const metadata = privateMeta('Your other address');
export default async function OtherAddress({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params, a = await requireAccount(`/account/link/${encodeURIComponent(token)}`);
  const l = await api<EmailLook>('email_look', { account_id: a.id, token_hash: sha256(token) });
  const choice = (how: 'main' | 'second' | 'join', label: string, variant = '', confirm?: string) => <Form action={emailUse} submit={label} variant={variant} className="" confirm={confirm} testId={`use-${how}`}><input type="hidden" name="token" value={token} /><input type="hidden" name="how" value={how} /></Form>;
  return (
    <div className="wrap narrow acct-page">
      <h1>Your other address</h1>
      {!l.ok ? <div className="note bad"><p>This link does not work here. It lasts an hour, works once, and only while you are signed in to the account that asked for it. You are signed in as {a.email}.</p><p><Link href="/account/emails">Ask for a new link</Link></p></div>
        : a.acting ? <p className="note">Only the member can do this.</p>
        : l.stop ? <div className="note bad" data-testid="join-stop"><p>{l.stop}</p><p><Link href="/account/emails">Back to my addresses</Link></p></div>
        : l.other ? <div className="card stack" data-testid="join-look"><p><strong>{l.email}</strong> has an account of its own, as {l.other.name}, since {day(l.other.since)}. It holds {hasLine(l.other.has)}.</p>
          <p>Join it with this one ({l.main}) and everything is in one place: your rentals, listings, reviews and credit. Both addresses sign you in. The other account closes, and it cannot be undone.</p>
          <p className="small muted">The name, phone number and settings of this account stay.</p>
          {choice('join', 'Join the two accounts', '', `Join ${l.email} with ${l.main}? It cannot be undone.`)}<p><Link href="/account/emails">Leave them as they are</Link></p></div>
        : <div className="card stack" data-testid="email-choose"><p><strong>{l.email}</strong> is yours. How do you want to use it?</p>
          {choice('main', l.mine ? `Make it my main address` : 'Sign in with it from now on')}<p className="small muted">We write to it from now on. {l.main} goes on signing you in, so nobody can take your account by changing the address. You can remove it after a week.</p>
          {l.mine ? null : <>{choice('second', 'Keep it as a second address', 'ghost')}<p className="small muted">You can sign in with both. We go on writing to {l.main}.</p></>}</div>}
    </div>
  );
}
