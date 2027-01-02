import '@almash/kit/learn/learn.css';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { JsonLd, Crumbs } from '@/features/site/parts';
import { CategoryBar } from '@/features/site/CategoryBar';
import { learn } from '@/features/learn/server';
import { SITE } from '@/lib/site-seo';

// One topic of the member guide on its own page (row 85, guides on the public site): found by search, linked from the
// guide's contents and from the blog, in the sitemap. The text is the guide's own, edited in docs/guides or by Admin.
export const dynamic = 'force-dynamic';
type P = { params: Promise<{ slug: string }> };
const find = async (slug: string) => {
  const g = await learn.publicGuide('member').catch(() => null);
  const i = g ? g.sections.findIndex((s) => s.slug === slug) : -1;
  return g && i >= 0 ? { g, i, s: g.sections[i]! } : null;
};
const fit = (t: string, min: number, max: number, pad: string) => { let x = t.trim(); if (x.length < min) x = `${x} ${pad}`.trim(); return x.length > max ? `${x.slice(0, max - 1).replace(/\s+\S*$/, '')}.` : x; };
const plain = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();
export async function generateMetadata({ params }: P) {
  const f = await find((await params).slug);
  if (!f) return {};
  return pageMeta(SITE, { title: fit(`${f.s.title}: Ajar guide`, 20, 60, 'to renting'), description: fit(`${f.s.title}: ${f.s.blurb || plain(f.s.html)}`, 70, 160, 'Step by step from the Ajar member guide.'), path: `/guide/${f.s.slug}` });
}
export default async function GuideSection({ params }: P) {
  const f = await find((await params).slug);
  if (!f) notFound();
  const { g, i, s } = f, prev = g.sections[i - 1], next = g.sections[i + 1];
  const trail = [['Home', '/'], ['Member guide', '/guide'], [s.title]] as const;
  return (
    <div className="wrap narrow">
      <JsonLd trail={trail} path={`/guide/${s.slug}`} />
      <Crumbs trail={trail} /><CategoryBar />
      <article className="lr-card lr-guide" data-testid="guide-section">
        <h1>{s.title}</h1>
        {s.blurb ? <p className="lr-muted">{s.blurb}</p> : null}
        {/* the HTML is made by the kit's guide Markdown, which escapes everything the author typed */}
        <div className="gd" dangerouslySetInnerHTML={{ __html: s.html }} />
      </article>
      <nav className="row" aria-label="More of the guide" style={{ justifyContent: 'space-between', marginTop: 16 }}>
        {prev ? <Link href={`/guide/${prev.slug}`}>Before this: {prev.title}</Link> : <span />}
        <Link href="/guide">The whole member guide</Link>
        {next ? <Link href={`/guide/${next.slug}`}>Next: {next.title}</Link> : <span />}
      </nav>
    </div>
  );
}
