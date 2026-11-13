import { clearCookieHeader } from '@almash/kit/sso/session.ts';
import { appUrl, SLUG } from '@/lib/env';

export const dynamic = 'force-dynamic';
const out = () => new Response(null, { status: 303, headers: { location: `${appUrl()}/`, 'set-cookie': clearCookieHeader(SLUG), 'cache-control': 'no-store' } });
export const POST = out;
export const GET = out;
