import { notFound } from 'next/navigation';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { Page } from '@/features/site/Page';
import { Blocks } from '@/features/site/Blocks';
import { contentGet, media } from '@/server/site';

// A page the team writes in Admin (for example a seasonal guide or a partner page), with its own title and snippet.
export const revalidate = 300;
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const c = await contentGet('page', (await params).slug);
  if (!c) return { title: 'Not found', robots: { index: false } };
  return pageMeta(SITE, { title: c.meta_title ?? c.title, rawTitle: true, description: c.meta_description ?? '', path: c.path, image: c.image ? media(c.image) : null });
}
export default async function ContentPage({ params }: { params: Promise<{ slug: string }> }) {
  const c = await contentGet('page', (await params).slug);
  if (!c) notFound();
  return <Page title={c.title} path={c.path}><Blocks text={c.body} /></Page>;
}
