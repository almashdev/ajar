import 'server-only';
import type { GscConfig } from '@almash/kit/src/seo/gsc-google.ts';
import { appUrl, env, isProd } from '@/lib/env';
import { seoPages } from '@/server/site';
import { fakeGscFetch } from './fake';

// Google Search Console: the real adapter when the Google OAuth client is set, the fake outside production, nothing
// in production without keys (the owner step says what to add).
export type GscMode = 'google' | 'fake' | 'off';
export function gscMode(): GscMode {
  if (env('GOOGLE_OAUTH_CLIENT_ID') && env('GOOGLE_OAUTH_CLIENT_SECRET')) return 'google';
  return isProd() ? 'off' : 'fake';
}
export function gscConfig(): GscConfig {
  const keys = gscMode() === 'google' ? { id: env('GOOGLE_OAUTH_CLIENT_ID')!, secret: env('GOOGLE_OAUTH_CLIENT_SECRET')! } : gscMode() === 'fake' ? { id: 'fake', secret: 'fake' } : null;
  return { keys, origin: appUrl(), callbackUrl: `${appUrl()}/api/google/search-console/callback`, inspectRoom: 20 };
}
/** The fetch the sync uses: Google's, or the fake answering from this site's own sitemap pages. */
export function gscFetch(): typeof fetch {
  if (gscMode() !== 'fake') return fetch;
  return fakeGscFetch(appUrl(), async () => { const s = await seoPages(); return ['/', '/rent', ...s.categories.map((c) => `/rent/${c.id}`), ...s.listings.map((l) => `/listing/${l.slug}`)].slice(0, 200); });
}
