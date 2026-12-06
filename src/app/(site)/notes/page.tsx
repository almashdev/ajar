import '@almash/kit/blog/blog.css';
import { notFound } from 'next/navigation';
import { BlogIndex, indexMeta } from '@almash/kit/blog/pages';
import { NOTES } from '@/features/notes/config';
import { SITE } from '@/lib/site-seo';
import { publishedNotes } from '@/server/notes';
import { storeHost } from '@/server/store';

// REQ-085: the quiet blog, on the Ajar site only (a store's own address has no notes). No menu item; one small footer link; posts are in the sitemap.
export const dynamic = 'force-dynamic';
export const generateMetadata = () => indexMeta(SITE, NOTES);
export default async function Notes() {
  if (await storeHost()) notFound();
  return <BlogIndex cfg={NOTES} posts={await publishedNotes()} />;
}
