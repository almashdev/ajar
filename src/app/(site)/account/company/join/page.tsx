import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { requireAccount } from '@/server/account';
import { Form } from '@/features/forms/Form';
import { companyJoin } from '@/server/actions/company';

// Joining a business account from an invite link (YP-42): the invite works for the account with the invited email.
export const metadata = privateMeta('Join a business account');
export default async function Join({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const sp = await searchParams;
  const t = /^[A-Za-z0-9_-]{16,200}$/.test(sp.t ?? '') ? sp.t! : '';
  await requireAccount(`/account/company/join${t ? `?t=${t}` : ''}`);
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <p><Link href="/account">Back to my account</Link></p>
      <h1>Join a business account</h1>
      {t ? <><p>Join the team to rent on the company&rsquo;s monthly invoice and share listings with your colleagues.</p>
        <Form action={companyJoin} submit="Join the team" testId="company-join" className=""><input type="hidden" name="t" value={t} /></Form></>
        : <p className="muted">This link is not complete. Open the link in the invite email again.</p>}
    </div>
  );
}
