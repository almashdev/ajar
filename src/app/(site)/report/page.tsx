import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Page } from '@/features/site/Page';
import { LeadForm } from '@/features/site/LeadForm';

// Report a listing or a member. It reaches the team the way the contact form does, with the page it is about.
const ABOUT = /^\/(listing|shop|shops|ask)\/[a-z0-9-]{1,120}$/;
export const metadata = { title: 'Report a problem | Ajar', robots: { index: false, follow: false } };
export default async function Report({ searchParams }: { searchParams: Promise<{ about?: string }> }) {
  const { about = '' } = await searchParams;
  if (!ABOUT.test(about)) notFound();
  return (
    <Page title="Report a problem" path="/report" lead="Our team reads every report and can hide a listing or suspend an account. The other person is not told who reported it.">
      <p>About <Link href={about}>this page</Link>.</p>
      <div className="card"><LeadForm form="contact" keep="report" follow={false} path={about} cta="Send the report" ask="What is wrong? A scam, something not allowed, not theirs to rent, or something else" /></div>
      <p className="small muted" style={{ marginTop: 14 }}>In danger, or something was stolen? Call the police first, then tell us.</p>
    </Page>
  );
}
