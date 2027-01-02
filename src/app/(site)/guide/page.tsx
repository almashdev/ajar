import '@almash/kit/learn/learn.css';
import { notFound } from 'next/navigation';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { GuideBook } from '@almash/kit/src/learn/ui.tsx';
import { JsonLd, Crumbs } from '@/features/site/parts';
import { CategoryBar } from '@/features/site/CategoryBar';
import { learn } from '@/features/learn/server';
import { SITE } from '@/lib/site-seo';
import Link from 'next/link';

export const dynamic = 'force-dynamic';
export const generateMetadata = () => pageMeta(SITE, { title: 'Member guide to renting and listing on Ajar', description: 'Step by step for members: list an item, send a rent request, accept an offer, pay, pick up, return and get paid, with what to check at each step.', path: '/guide' });

export default async function Guide() {
  const g = await learn.publicGuide('member').catch(() => null);
  if (!g) notFound();
  const trail = [['Home', '/'], ['Member guide']] as const;
  return (
    <div className="wrap narrow">
      <JsonLd trail={trail} path="/guide" />
      <Crumbs trail={trail} /><CategoryBar />
      <GuideBook guides={[g]} portal={g.portal} base="/guide" />
      <nav aria-label="Guide topics" data-testid="guide-topics"><h2>Each topic on its own page</h2><ul className="row">{g.sections.map((s) => <li key={s.slug}><Link href={`/guide/${s.slug}`}>{s.title}</Link></li>)}</ul></nav>
    </div>
  );
}
