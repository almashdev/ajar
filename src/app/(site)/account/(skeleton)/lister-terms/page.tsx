import Link from 'next/link';
import { CONSENT_TEXT } from '@almash/kit/src/esign/content.ts';
import { privateMeta } from '@/features/account/AuthShell';
import { Form } from '@/features/forms/Form';
import { TermsText } from '@/features/people/TermsText';
import { day } from '@/lib/format';
import { signProgramTerms } from '@/server/actions/people';
import { requireAccount } from '@/server/account';
import { programTerms } from '@/server/program-terms';

// The program terms of a lister (0293): read, sign, and sign again when they change. Nothing is asked until an Admin turns it on.
export const metadata = privateMeta('Program terms');
export default async function ListerTerms() {
  const a = await requireAccount('/account/lister-terms'), { terms: t, text } = await programTerms(a.id);
  return (
    <div className="wrap narrow acct-page">
      <h1>Program terms</h1>
      {t.signed_at ? <p className={t.state === 'signed' ? 'note ok' : 'note'} data-testid="signed">You signed version {t.signed_version} on {day(t.signed_at)}.{t.document_id ? <> <a href={`/account/documents/${t.document_id}`}>Download your copy</a>.</> : t.state === 'signed' ? ' Your copy is ready in about a minute.' : ''}</p> : null}
      {text ? <>{t.state === 'again' ? <p className="note">The terms changed on {day(t.published_at)}. Please read the new ones and sign again. What you agreed with a renter stays as it is.</p> : <p>These are the terms between you and Ajar when you rent out your items. Read them, then sign below.</p>}
        <TermsText blocks={text.blocks} />
        {a.acting ? <p className="note">Only the member can sign.</p> : <div className="card"><Form action={signProgramTerms} submit="Sign the terms" busyText="Signing" testId="sign-form"><input type="hidden" name="content_sha256" value={text.sha} />
          <label className="field"><span>Type your full name to sign</span><input type="text" name="signed_name" required maxLength={120} autoComplete="name" /><small>As it is on your account: {text.signer}.</small></label>
          <label className="check"><input type="checkbox" name="consent" required /> <span>{CONSENT_TEXT}</span></label></Form></div>}</>
        : t.signed_at ? null : <p>There is nothing to sign.</p>}
      <p><Link href="/account/lister-documents">My lister documents</Link></p>
    </div>
  );
}
