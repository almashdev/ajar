import type { MetadataRoute } from 'next';
import { indexTotal } from '@almash/kit/src/seo/page-files.ts';
import { SITE } from '@/lib/site-seo';
import { seoParts } from '@/server/seo-sitemap';

// Sign-in, portals, /api and /internal are closed; staging is closed entirely. No crawler is named, refused or paced (the owner). (The kit's robotsTxt has the same rules;
// this is the Next metadata form of them.)
export const dynamic = 'force-dynamic';
const PRIVATE = ['/account', '/investor', '/staff', '/admin', '/api/', '/internal/', '/sso/', '/sign-in', '/create-account', '/reset-password', '/update-password', '/verify-email', '/become-a-lister', '/answer/', '/sign/', '/invoice/', '/unsubscribe', '/u/', '/cal/', '/media/listing/*/private'];
export default async function robots(): Promise<MetadataRoute.Robots> {
  if (process.env.APP_ENV === 'staging') return { rules: [{ userAgent: '*', disallow: '/' }] };
  // our own pages and listings first, in one small file (platform REQ-155). Every index is named; when the lists cannot be read the first one is, and it leads to the strongest files
  const more = await seoParts().then((p) => indexTotal(p, { files: 49_999 }), () => 1);
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: [...PRIVATE, '/*?q=', '/*?sort=', '/*?page=', '/*?letter='] }],
    sitemap: [`${SITE.origin}/sitemaps/core.xml`, `${SITE.origin}/sitemap.xml`, ...Array.from({ length: more - 1 }, (_, i) => `${SITE.origin}/sitemaps/index-${i + 2}.xml`)], host: SITE.origin
  };
}
