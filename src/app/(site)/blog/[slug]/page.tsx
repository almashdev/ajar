import Link from 'next/link';
import { notFound } from 'next/navigation';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { article } from '@almash/kit/src/seo/jsonld.ts';
import { SITE } from '@/lib/site-seo';
import { JsonLd, Crumbs } from '@/features/site/parts';
import { CategoryBar } from '@/features/site/CategoryBar';
import { Blocks } from '@/features/site/Blocks';
import { contentGet, media } from '@/server/site';
import { when } from '@/lib/format';

export const revalidate = 300;
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const c = await contentGet('post', (await params).slug);
  if (!c) return { title: 'Not found', robots: { index: false } };
  return pageMeta(SITE, { title: c.meta_title ?? c.title, rawTitle: true, description: c.meta_description ?? '', path: c.path, image: c.image ? media(c.image) : null, type: 'article', published: c.published_at, modified: c.updated_at });
}
export default async function Post({ params }: { params: Promise<{ slug: string }> }) {
  const c = await contentGet('post', (await params).slug);
  if (!c) notFound();
  const trail = [['Home', '/'], ['Blog', '/blog'], [c.title]] as const;
  return (
    <article className="wrap narrow">
      <JsonLd trail={trail} path={c.path} nodes={[article(SITE, { headline: c.title, path: c.path, description: c.meta_description ?? undefined, image: c.image ? media(c.image) : undefined, published: c.published_at, modified: c.updated_at, author: 'The Ajar team' })]} />
      <Crumbs trail={trail} /><CategoryBar />
      <h1>{c.title}</h1>
      <p className="small muted">By the Ajar team, {when(c.published_at)}</p>
      {c.image ? <img src={media(c.image)} alt="" className="shop-banner" width={1200} height={300} /> : null}
      <Blocks text={c.body} />
      <p className="row"><Link className="btn btn--ghost ghost" href="/blog">More from the blog</Link><Link className="btn btn--primary" href="/rent">Browse rentals</Link></p>
    </article>
  );
}
