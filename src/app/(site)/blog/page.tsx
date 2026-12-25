import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { Page } from '@/features/site/Page';
import { contentList } from '@/server/site';
import { when } from '@/lib/format';

// The Ajar blog: posts the team writes in Admin, newest first. Each post has its own page in the sitemap.
export const revalidate = 300;
export const generateMetadata = () => pageMeta(SITE, { title: 'The Ajar blog: renting and listing tips', description: 'Guides from the Ajar team on renting what you need for a weekend and earning from the things you own: checklists, prices, photos and pickup.', path: '/blog' });
export default async function Blog() {
  const posts = await contentList('post').catch(() => []);
  return (
    <Page title="The Ajar blog" path="/blog" lead="Tips for renting what you need and earning from what you own.">
      {posts.length ? <ul className="posts">{posts.map((x) => <li key={x.slug}><h2><Link href={x.path}>{x.title}</Link></h2><p className="small muted">{when(x.published_at)}</p><p>{x.summary}</p></li>)}</ul>
        : <p className="muted">The first posts are on their way. Meanwhile, the <Link href="/guide">member guide</Link> answers how renting and listing work.</p>}
      <p className="small">Step by step: <Link href="/guide">the member guide</Link>, one topic a page. How Ajar itself works, from the people who run it: <Link href="/notes">Notes</Link>. Follow the blog by <a href="/blog/rss.xml">RSS feed</a>.</p>
    </Page>
  );
}
