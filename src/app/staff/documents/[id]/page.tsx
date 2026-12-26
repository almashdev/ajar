import Link from 'next/link';
import { notFound } from 'next/navigation';
import '@almash/kit/sign-docs/sign-docs.css';
import { type DocView } from '@almash/kit/sign-docs';
import { SignDoc } from '@almash/kit/sign-docs/Staff';
import { SIGN_WORDS } from '@/features/documents/words';
import { Refusal } from '@/lib/db/repo';
import { asStaff, requireStaff } from '@/server/staff';

export const dynamic = 'force-dynamic';
export default async function Document({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireStaff(`/staff/documents/${id}`);
  const d = await asStaff<DocView>('staff_read', 'sign_doc', { id }).catch((e: unknown) => { if (e instanceof Refusal && e.code === 'P0001') return null; throw e; });
  if (!d) notFound();
  return (<>
    <p className="small"><Link href="/staff/documents">Documents to sign</Link></p>
    <h1>{d.title}</h1>
    <p className="muted">{d.number}{d.by ? `, made by ${d.by}` : ''}</p>
    <SignDoc doc={d} words={SIGN_WORDS} />
  </>);
}
