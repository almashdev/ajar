import type { MetadataRoute } from 'next';
import { SITE } from '@/lib/site-seo';

// Sign-in, portals, /api and /internal are closed; staging is closed entirely. No crawler is named, refused or paced (the owner). (The kit's robotsTxt has the same rules;
// this is the Next metadata form of them.)
export const dynamic = 'force-dynamic';
const PRIVATE = ['/account', '/investor', '/staff', '/admin', '/api/', '/internal/', '/sso/', '/sign-in', '/create-account', '/reset-password', '/update-password', '/verify-email', '/become-a-lister', '/answer/', '/sign/', '/unsubscribe', '/u/', '/cal/', '/media/listing/*/private'];
export default function robots(): MetadataRoute.Robots {
  if (process.env.APP_ENV === 'staging') return { rules: [{ userAgent: '*', disallow: '/' }] };
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: [...PRIVATE, '/*?q=', '/*?sort=', '/*?page=', '/*?letter='] }],
    sitemap: `${SITE.origin}/sitemap.xml`, host: SITE.origin
  };
}
