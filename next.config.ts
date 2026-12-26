import type { NextConfig } from 'next';
import { SCHEMA_MARKER } from './src/lib/schema-marker';

// One Next.js app for the site and every portal, built as a standalone Node server for the Ajar container on the
// Almash server (behind Caddy, Cloudflare as DNS and proxy only). Every response names the schema it was built for.
const noindex = [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }];
// Retired places (REQ-027, kit removed-pages) are found in the shared world place files at run time, so the standalone build carries them.
const PLACES = ['./node_modules/@almash/kit/data/world-places/*'];
const config: NextConfig = {
  output: 'standalone',
  outputFileTracingIncludes: Object.fromEntries(['/where/[[...path]]', '/rent-a/[item]/[[...rest]]', '/lend/[item]/[angle]/[[...rest]]', '/earn/[item]/[[...place]]'].map((r) => [r, PLACES])),
  reactStrictMode: true,
  poweredByHeader: false,
  images: { unoptimized: true },
  serverExternalPackages: ['postgres'],
  experimental: { serverActions: { bodySizeLimit: '2mb' }, proxyClientMaxBodySize: '16mb' },
  // the universal links and app links files of the store apps
  async rewrites() {
    return [
      // the Search Console and Bing verification slot (kit 0.1.7)
      { source: '/:file(google[0-9a-z]+\\.html)', destination: '/api/site-verification/:file' },
      { source: '/BingSiteAuth.xml', destination: '/api/site-verification/BingSiteAuth.xml' },
      { source: '/.well-known/apple-app-site-association', destination: '/api/app-links/apple' },
      { source: '/apple-app-site-association', destination: '/api/app-links/apple' },
      { source: '/.well-known/assetlinks.json', destination: '/api/app-links/android' }
    ];
  },
  // the request page was /ask/<item> (REQ-052)
  async redirects() {
    return [{ source: '/ask/:item', destination: '/request/:item', permanent: true }];
  },
  async headers() {
    return [
      { source: '/:path*', headers: [{ key: 'x-almash-schema', value: SCHEMA_MARKER }] },
      ...['/account', '/app', '/pay', '/staff', '/admin', '/api', '/sso', '/sign-in', '/create-account', '/reset-password', '/update-password', '/verify-email', '/answer', '/unsubscribe'].flatMap((p) => [{ source: p, headers: noindex }, { source: `${p}/:path*`, headers: noindex }]),
      ...(process.env.APP_ENV === 'staging' ? [{ source: '/:path*', headers: noindex }] : [])
    ];
  }
};
export default config;
