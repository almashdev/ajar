import { NextResponse, type NextRequest } from 'next/server';
import { applySecurity } from '@almash/kit/security/headers.ts';
import { crossSiteWriteRefused, CROSS_SITE_REFUSAL, unusedFrameworkPath } from '@almash/kit/security/request-guard.ts';
import { createShield, DEFAULT_PORTAL_SEGMENTS } from '@almash/kit/security/bot-shield.ts';

// Before every page and route: the bot shield (scrapers refused, crawlers kept out of portals and off query views),
// the cross-site write guard, and the security headers with a per-request nonce CSP.
const { shield } = createShield({ portalSegments: [...DEFAULT_PORTAL_SEGMENTS, 'verify-email', 'answer', 'unsubscribe', 'pay', 'app'], queryViewPattern: /^\/(rent|in|listing)(\/|$)/ });

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (unusedFrameworkPath(pathname)) return new NextResponse('Not found', { status: 404 });
  const s = shield(req.method, req.url, req.headers.get('user-agent'));
  if (s.kind === 'refuse') return new NextResponse('Not available', { status: 403, headers: { 'x-robots-tag': 'noindex' } });
  if (s.kind === 'redirect') return NextResponse.redirect(s.location, 301);
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? req.nextUrl.host;
  const seenUrl = `${req.nextUrl.protocol}//${host}${pathname}`;
  if (crossSiteWriteRefused(req.method, seenUrl, req.headers.get('origin'), req.headers.get('sec-fetch-site'), ['/internal/', '/api/tick', '/api/webhooks/', '/api/unsubscribe'])) {
    return new NextResponse(CROSS_SITE_REFUSAL, { status: 403 });
  }
  const dev = process.env.NODE_ENV === 'development';
  const reqHeaders = new Headers(req.headers);
  const out = new Headers();
  const { nonce } = applySecurity(out, { turnstile: true, stripe: pathname.startsWith('/pay/'), upgrade: !dev && req.nextUrl.protocol === 'https:' });
  if (dev) out.set('Content-Security-Policy', out.get('Content-Security-Policy')!.replace("script-src ", "script-src 'unsafe-eval' "));
  reqHeaders.set('x-nonce', nonce);
  reqHeaders.set('content-security-policy', out.get('Content-Security-Policy')!);
  reqHeaders.set('x-path', pathname);
  const res = NextResponse.next({ request: { headers: reqHeaders } });
  out.forEach((v, k) => { if (k !== 'x-nonce') res.headers.set(k, v); });
  return res;
}
export const config = { matcher: ['/((?!_next/static|favicon.ico|brand/|icon.svg).*)'] };
