import '@almash/kit/blog/blog.css';
import { notFound } from 'next/navigation';
import { BlogPostView, postMeta } from '@almash/kit/blog/pages';
import { NOTES } from '@/features/notes/config';
import { SITE } from '@/lib/site-seo';
import { publishedNote } from '@/server/notes';
import { JsonLd } from '@/features/site/parts';
import { CategoryBar } from '@/features/site/CategoryBar';
import { storeHost } from '@/server/store';

export const dynamic = 'force-dynamic';
interface Props { params: Promise<{ slug: string }> }
export async function generateMetadata({ params }: Props) {
  const p = await publishedNote((await params).slug);
  return p ? postMeta(SITE, NOTES, p) : { title: 'Not found', robots: { index: false } };
}
export default async function Note({ params }: Props) {
  if (await storeHost()) notFound();
  const p = await publishedNote((await params).slug);
  if (!p) notFound();
  return <><JsonLd /><div className="wrap"><CategoryBar /></div><BlogPostView seo={SITE} cfg={NOTES} post={p} /></>;
}
