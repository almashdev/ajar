import { headers } from 'next/headers';
import Link from 'next/link';
import '@almash/kit/sign-docs/sign-docs.css';
import { CONSENT_TEXT } from '@almash/kit/src/esign/index.ts';
import { signDay } from '@almash/kit/sign-docs';
import { SignDocument } from '@almash/kit/sign-docs/SignForm';
import { AuthShell, privateMeta } from '@/features/account/AuthShell';
import { SIGN_WORDS } from '@/features/documents/words';
import { signDocs } from '@/server/sign-docs';

// A document to sign, by its private link (REQ-112): read it, fill in the marked places, sign. No account is needed.
export const metadata = { ...privateMeta('Sign a document'), referrer: 'no-referrer' as const };
export const dynamic = 'force-dynamic';
const Help = () => <>Reply to the email it came with, or write to us from the <Link href="/contact">contact page</Link>, and we send you a new link.</>;
export default async function Sign({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params, d = await signDocs.open(token, await headers());
  if (d === 'limited') return <AuthShell title="Wait a little"><p>This page was opened too many times in the last hour. Try again later.</p></AuthShell>;
  if (!d) return <AuthShell title="This link does not work"><p>It is not complete, or the document was withdrawn. <Help /></p></AuthShell>;
  if (d.status === 'expired') return <AuthShell title="This link has ended"><p>The time to sign is over. <Help /></p></AuthShell>;
  return (
    <div className="wrap" style={{ maxWidth: 820, paddingTop: 28, paddingBottom: 40 }}>
      <h1>{d.title}</h1>
      <p className="muted">{d.number}, for {d.name}. {d.status === 'open' ? `Read it, fill in the marked places and sign by ${signDay(d.until, SIGN_WORDS.timeZone)}.` : null}</p>
      <SignDocument token={token} doc={d} timeZone={SIGN_WORDS.timeZone} consent={CONSENT_TEXT} />
    </div>
  );
}
