import Link from 'next/link';
import '@almash/kit/sign-docs/sign-docs.css';
import { type DocRow } from '@almash/kit/sign-docs';
import { SignDocsList } from '@almash/kit/sign-docs/SignDocsList';
import { SignDocUpload } from '@almash/kit/sign-docs/Staff';
import { SIGN_WORDS } from '@/features/documents/words';
import { asStaff, requireStaff } from '@/server/staff';

// Documents to sign (REQ-112): upload any PDF, check the places the tool found, send it, and follow it until it is signed.
export const dynamic = 'force-dynamic';
export default async function Documents({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireStaff('/staff/documents');
  const q = ((await searchParams).q ?? '').slice(0, 60), rows = await asStaff<DocRow[]>('staff_read', 'sign_docs', { q });
  return (<>
    <h1>Documents to sign</h1>
    <p className="muted">Send any PDF to be signed: an agreement with a rental business, a waiver, a form. The terms of a rental are signed in the rental itself, not here.</p>
    <section className="card" style={{ marginBottom: 20 }}><h2>New document</h2><SignDocUpload words={SIGN_WORDS} /></section>
    <form method="get" action="/staff/documents" className="lead-filters"><label className="field"><span>Search</span><input type="search" name="q" defaultValue={q} maxLength={60} placeholder="Title, number, name or email" /></label>
      <div className="row"><button className="btn sm">Show</button>{q ? <Link href="/staff/documents">Clear</Link> : null}</div></form>
    {q && !rows.length ? <p>No document fits that search.</p> : <SignDocsList rows={rows} words={SIGN_WORDS} />}
  </>);
}
