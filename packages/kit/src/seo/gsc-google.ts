import { GscError, GSC_SCOPE, runGscSync, type Begin, type GscSummary } from './gsc-sync.ts';

// Google Search Console, read by the site itself. An Admin connects once (Marketing > SEO, "Connect Google Search
// Console"): OAuth with a Google client of the business, the webmasters scope (read, and submit the sitemap), offline
// access; the refresh token goes to the business's vault. Once a day the tick runs /api/jobs/gsc when the database says
// the day's sync is due; runGscSync (./gsc-sync.ts) does the work with plain fetch. No token is ever logged.
//
// Wiring (app/api/jobs/gsc/route.ts):
//   export async function POST(req: Request) {
//     if (!(await jobAuthorized(req))) return new Response('Forbidden', { status: 403 });
//     return Response.json(await runGscSyncNow(gscConfig, { begin: () => db.rpc('server_gsc_sync_begin'), finish: (p) => db.rpc('server_gsc_sync_finish', { p }) }));
//   }

export interface GoogleKeys { id: string; secret: string }
export interface GscConfig { keys: GoogleKeys | null; origin: string; callbackUrl: string; inspectRoom?: number }

export function gscConsentUrl(c: GscConfig, state: string): string | null {
  if (!c.keys) return null;
  const q = new URLSearchParams({ client_id: c.keys.id, redirect_uri: c.callbackUrl, response_type: 'code', scope: `openid email ${GSC_SCOPE}`, access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

/** The code from the consent screen: the refresh token and the account's address. */
export async function gscExchange(c: GscConfig, code: string, f: typeof fetch = fetch): Promise<{ refreshToken: string | null; email: string | null; scopeOk: boolean }> {
  if (!c.keys) throw new Error('The Google app keys are not set');
  const r = await f('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: c.keys.id, client_secret: c.keys.secret, redirect_uri: c.callbackUrl, grant_type: 'authorization_code' }), signal: AbortSignal.timeout(15_000) });
  const d = (await r.json().catch(() => ({}))) as { refresh_token?: string; id_token?: string; scope?: string; error?: string };
  if (!r.ok) throw new Error(`Google refused the code (${d.error ?? r.status})`);
  let email: string | null = null;
  try { const part = d.id_token?.split('.')[1]; if (part) email = (JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as { email?: string }).email ?? null; } catch { email = null; }
  // the person may untick Search Console on Google's screen: then the connection could read nothing
  return { refreshToken: d.refresh_token ?? null, email, scopeOk: typeof d.scope !== 'string' || d.scope.split(/\s+/).includes(GSC_SCOPE) };
}

export async function gscAccessToken(c: GscConfig, refresh: string, f: typeof fetch = fetch): Promise<string> {
  if (!c.keys) throw new GscError('The Google app keys are not set');
  const r = await f('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: c.keys.id, client_secret: c.keys.secret, refresh_token: refresh, grant_type: 'refresh_token' }), signal: AbortSignal.timeout(15_000) });
  const d = (await r.json().catch(() => ({}))) as { access_token?: string; error?: string };
  if (!r.ok || !d.access_token) {
    if (d.error === 'invalid_grant') throw new GscError('Google no longer accepts the connection: connect Google Search Console again', true);
    throw new GscError(`Google refused the token (${d.error ?? r.status})`);
  }
  return d.access_token;
}

/** The day's sync, when it is due. */
export function runGscSyncNow(c: GscConfig, db: { begin(): Promise<Begin>; finish(p: Record<string, unknown>): Promise<unknown> }, f: typeof fetch = fetch): Promise<GscSummary> {
  return runGscSync({ begin: db.begin, finish: db.finish, token: (refresh) => gscAccessToken(c, refresh, f), fetch: f, base: c.origin, inspectRoom: c.inspectRoom ?? 50 });
}
