import Link from 'next/link';
import { stop } from '@almash/kit/time';
import { privateMeta } from '@/features/account/AuthShell';
import { Form } from '@/features/forms/Form';
import { DOC_KIND, DOC_KINDS, DOC_STATE, DOC_TONE, TERMS_STATE, type ListerDoc, type ProgramTerms } from '@/features/people/words';
import { ListerDocUpload } from '@/features/uploads/parts';
import { api } from '@/lib/db/repo';
import { day } from '@/lib/format';
import { listerDocWithdraw } from '@/server/actions/people';
import { requireAccount } from '@/server/account';

// A lister's own papers: what they sent us, where each stands, and the program terms once there are some to sign (0291).
export const metadata = privateMeta('My lister documents');
export default async function ListerDocuments() {
  const a = await requireAccount('/account/lister-documents');
  const [docs, t] = await Promise.all([api<ListerDoc[]>('lister_documents', { account_id: a.id }), api<ProgramTerms>('program_terms', { account_id: a.id })]);
  return (
    <div className="wrap narrow acct-page">
      <h1>My lister documents</h1>
      {t.asked || t.signed_at ? <div className="card" data-testid="terms-card"><strong>Program terms</strong><p>{TERMS_STATE[t.state]}{t.signed_at ? ` on ${day(t.signed_at)}` : ''}.</p><Link className={t.asked ? 'btn btn--primary btn--sm sm' : ''} href="/account/lister-terms">{t.asked ? 'Read and sign' : 'Open them'}</Link></div> : null}
      {a.lister_status === 'none' ? <p>Documents are for listers. <Link href="/become-a-lister">Set up your lister profile</Link> first.</p> : <section className="card" aria-labelledby="send-h"><h2 id="send-h" style={{ marginTop: 0 }}>Send a document</h2>
        <p className="small muted">A receipt or a registration shows that an item is yours. Insurance helps with a costly item. Our team looks at each one and answers you. Renters never see them.</p><ListerDocUpload kinds={DOC_KINDS} /></section>}
      <h2>What you sent</h2>
      {docs.length ? <ul className="stack" style={{ listStyle: 'none', padding: 0 }} data-testid="lister-docs">{docs.map((d) => <li key={d.id} className="card stack">
        <span className="row"><strong>{DOC_KIND[d.kind]}</strong><span className={`badge ${DOC_TONE[d.status]}`}>{DOC_STATE[d.status]}</span></span>
        <span className="small muted">Sent {stop(day(d.sent_at))}{d.expires_on ? ` ${d.status === 'expired' ? 'Ran out on' : 'Good until'} ${stop(day(d.expires_on))}` : ''}{d.note ? ` ${d.note}` : ''}</span>
        {d.reason ? <p className="note bad">{d.reason}</p> : null}{d.status === 'expired' ? <p>Send the new one above.</p> : null}
        <span className="row">{d.file ? <a href={`/account/lister-documents/file?id=${d.id}`} target="_blank" rel="noopener">Open the file</a> : null}
          {['sent', 'returned'].includes(d.status) ? <Form action={listerDocWithdraw} submit="Take it back" variant="ghost sm" className="inline" confirm="Take this document back? The file is deleted."><input type="hidden" name="id" value={d.id} /></Form> : null}</span></li>)}</ul> : <p className="muted">Nothing yet.</p>}
    </div>
  );
}
