import { NextResponse, type NextRequest } from 'next/server';
import { applySecurity } from '@almash/kit/src/security/headers.ts';
import { crossSiteWriteRefused, CROSS_SITE_REFUSAL, unusedFrameworkPath } from '@almash/kit/src/security/request-guard.ts';
import { createShield, DEFAULT_PORTAL_SEGMENTS } from '@almash/kit/src/security/bot-shield.ts';
import { isStoreHost, storeHostName, storePath } from '@/lib/hosts';
import { VIEW_MARK } from '@/lib/view-mark';

// Before every page and route: the bot shield (scrapers refused, crawlers kept out of portals and off query views),
// the cross-site write guard, and the security headers with a per-request nonce CSP.
const { shield } = createShield({ portalSegments: [...DEFAULT_PORTAL_SEGMENTS, 'verify-email', 'answer', 'unsubscribe', 'pay', 'sign', 'app', 'sp', 'u'], queryViewPattern: /^\/(rent|in|listing)(\/|$)/ });

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (unusedFrameworkPath(pathname)) return new NextResponse('Not found', { status: 404 });
  const s = shield(req.method, req.url, req.headers.get('user-agent'));
  if (s.kind === 'refuse') return new NextResponse('Not available', { status: 403, headers: { 'x-robots-tag': 'noindex' } });
  if (s.kind === 'redirect') return NextResponse.redirect(s.location, 301);
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? req.nextUrl.host;
  // white-label stores: a store host is served from /st (the database decides which live store it is); /st is never
  // reached on Ajar's own host
  const store = isStoreHost(host);
  if (!store && (pathname === '/st' || pathname.startsWith('/st/'))) return new NextResponse('Not found', { status: 404 });
  // customer account pages need a session: a visitor with neither the session nor the act-as cookie gets a real 307 to
  // sign-in here (the account layout checks the session itself, above the skeleton's Suspense boundary)
  // (the Almash login's own two addresses run signed out)
  if (!store && !pathname.startsWith('/account/almash/') && /^\/account(\/[^.]*)?$/.test(pathname) && !req.cookies.has('ajar_session') && !req.cookies.has('__Host-ajar_session') && !req.cookies.has('ajar_act_as') && !req.cookies.has('__Host-ajar_act_as')) {
    const u = req.nextUrl.clone(); u.pathname = '/sign-in'; u.search = `?next=${encodeURIComponent(pathname)}`;
    return NextResponse.redirect(u, 307);
  }
  const seenUrl = `${req.nextUrl.protocol}//${host}${pathname}`;
  if (crossSiteWriteRefused(req.method, seenUrl, req.headers.get('origin'), req.headers.get('sec-fetch-site'), ['/internal/', '/api/tick', '/api/agent', '/api/webhooks/', '/api/unsubscribe', '/api/wanted/stop'])) {
    return new NextResponse(CROSS_SITE_REFUSAL, { status: 403 });
  }
  // an Admin only looks at a member's account: nothing is sent from it. The signals of a visit are dropped, everything else gets the reason.
  const looks = req.method !== 'GET' && req.method !== 'HEAD' && /^\/api\//.test(pathname) && !/^\/api\/(staff|tick|agent|webhooks)(\/|$)/.test(pathname)
    && (req.cookies.get('__Host-ajar_act_as') ?? req.cookies.get('ajar_act_as'))?.value.startsWith(VIEW_MARK);
  if (looks) return /^\/api\/(track|lens|vitals)/.test(pathname) ? new NextResponse(null, { status: 204 }) : NextResponse.json({ ok: false, message: 'You are only looking at this account. Nothing was changed.' }, { status: 403 });
  const dev = process.env.NODE_ENV === 'development';
  const reqHeaders = new Headers(req.headers);
  const out = new Headers();
  // the PDF pages: pdf.js reads some scanned pictures (JPEG 2000) with WebAssembly. Without it such a page shows blank.
  const wasm = /^\/((sign|vendor\/pdfjs)\/|staff\/(documents|supplier-quotes)(\/|$))/.test(pathname);
  const { nonce } = applySecurity(out, { turnstile: true, wasm, ...cardCsp(pathname), upgrade: !dev && req.nextUrl.protocol === 'https:' });
  if (dev) out.set('Content-Security-Policy', out.get('Content-Security-Policy')!.replace("script-src ", "script-src 'unsafe-eval' "));
  reqHeaders.set('x-nonce', nonce);
  reqHeaders.set('content-security-policy', out.get('Content-Security-Policy')!);
  reqHeaders.set('x-path', pathname);
  reqHeaders.delete('x-store-host');
  if (store) reqHeaders.set('x-store-host', storeHostName(host));
  const to = store ? storePath(pathname) : null;
  let target: URL | null = null;
  if (to) { const u = req.nextUrl.clone(); u.pathname = to; target = u; }
  const res = target ? NextResponse.rewrite(target, { request: { headers: reqHeaders } }) : NextResponse.next({ request: { headers: reqHeaders } });
  if (to === '/st/missing') res.headers.set('x-robots-tag', 'noindex, nofollow');
  out.forEach((v, k) => { if (k !== 'x-nonce') res.headers.set(k, v); });
  return res;
}
/** The card processor's script and frames, only on pay pages and only for the processor in use (production defaults to Airwallex). */
function cardCsp(pathname: string): { airwallex?: boolean } {
  if (!pathname.startsWith('/pay/')) return {};
  const p = process.env.PAYMENTS_PROVIDER ?? (process.env.NODE_ENV === 'production' ? 'airwallex' : '');
  return p === 'airwallex' ? { airwallex: true } : {};
}
export const config = { matcher: ['/((?!_next/static|favicon.ico|brand/|fonts/|live-map/|icon.svg).*)'] };
