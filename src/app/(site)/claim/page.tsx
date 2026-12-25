import '@almash/kit/claim/claim.css';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { claimWords } from '@almash/kit/claim';
import { AuthShell, privateMeta } from '@/features/account/AuthShell';
import { Start } from '@/features/claim/Claim';
import { Turnstile } from '@/features/forms/Turnstile';
import { whereOf } from '@/features/shops/match';
import { readShops } from '@/server/shops';

// "Claim this business" (REQ-112): the address decides (0183), and everybody gets the same answer.
export const metadata = privateMeta('Claim your business');
export default async function ClaimPage({ searchParams }: { searchParams: Promise<{ shop?: string }> }) {
  const slug = String((await searchParams).shop ?? ''), s = (await readShops()).shops.find((x) => x.slug === slug), w = claimWords('Ajar');
  if (!s) notFound();
  if (s.joined) return <AuthShell title={`${s.name} is on Ajar`} lead="This shop has an owner on Ajar."><p>Is it yours? <Link href="/sign-in?next=/account/leads">Sign in</Link>, or <Link href="/contact">write to us</Link> if you think this is wrong.</p></AuthShell>;
  return (
    <AuthShell title={w.startTitle(s.name)} lead={w.startLead}>
      <p className="small muted">{whereOf(s)}. <Link href={`/shops/${s.slug}`}>See the page</Link></p>
      <Start slug={s.slug}><Turnstile /></Start>
    </AuthShell>
  );
}
