import { api } from '@/lib/db/repo';

// Caddy asks this before it gets a certificate for a host name (on-demand TLS): only the host of a live store gets one
// (a subdomain of an open store, or a verified own domain with its plan paid). Reached on the private network only.
export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
  const domain = (new URL(req.url).searchParams.get('domain') ?? '').toLowerCase();
  if (!/^[a-z0-9.-]{3,253}$/.test(domain)) return new Response('no', { status: 404 });
  // no answer from the database is not a no: Caddy tries again later instead of remembering a refusal
  let ok: boolean;
  try { ok = (await api<{ ok: boolean }>('store_tls_allowed', { host: domain })).ok; } catch { return new Response('try again', { status: 503 }); }
  return new Response(ok ? 'ok' : 'no', { status: ok ? 200 : 404 });
}
