// Cloudflare Turnstile on public forms (spec 9, 10.4). The widget site key is public; the secret stays on the server.
// Fails closed when a secret is configured and the check cannot be completed; with no secret (local, tests) it passes
// only when `allowMissingSecret` is set by the caller (never in production).
export interface TurnstileOptions { secret: string | undefined; token: string | null | undefined; ip?: string | null; fetcher?: typeof fetch; allowMissingSecret?: boolean }
export async function verifyTurnstile(o: TurnstileOptions): Promise<boolean> {
  if (!o.secret) return o.allowMissingSecret === true;
  if (!o.token || o.token.length > 2048) return false;
  try {
    const body = new URLSearchParams({ secret: o.secret, response: o.token, ...(o.ip ? { remoteip: o.ip } : {}) });
    const r = await (o.fetcher ?? fetch)('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body, signal: AbortSignal.timeout(5000) });
    return r.ok && ((await r.json()) as { success?: boolean }).success === true;
  } catch { return false; }
}
