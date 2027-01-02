import '@almash/kit/blog/blog.css';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BlogIndex } from '@almash/kit/blog/pages';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { Empty } from '@/features/site/Empty';
import { JsonLd } from '@/features/site/parts';
import { CategoryBar } from '@/features/site/CategoryBar';
import { NOTES } from '@/features/notes/config';
import { SITE } from '@/lib/site-seo';
import { publishedNotes } from '@/server/notes';
import { storeHost } from '@/server/store';

// REQ-085: the quiet blog, on the Ajar site only (a store's own address has no notes). No menu item; one small footer link; posts are in the sitemap.
export const dynamic = 'force-dynamic';
export const generateMetadata = () => pageMeta(SITE, { title: 'Notes from Ajar: how renting and listing work', rawTitle: true, description: 'How Ajar works, written by the people who run it: the steps, the rules and the small details behind renting and listing.', path: NOTES.basePath });
const trail = [['Home', '/'], ['Notes']] as const;
export default async function Notes() {
  if (await storeHost()) notFound();
  const posts = await publishedNotes();
  return <><JsonLd trail={trail} path={NOTES.basePath} /><div className="wrap"><CategoryBar /></div><BlogIndex cfg={NOTES} posts={posts} />
    {posts.length ? null : <div className="wrap narrow"><Empty title="The first note is on its way" action={<Link className="btn btn--primary" href="/guide">Read the member guide</Link>}><p>Short pieces on how renting and listing work.</p></Empty></div>}
    <div className="wrap"><p className="small">Notes say how Ajar works. For tips on renting and listing, read <Link href="/blog">the Ajar blog</Link>; for each step with pictures, <Link href="/guide">the member guide</Link>.</p></div></>;
}
