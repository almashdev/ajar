// (CarmaCars ee7f4cfc) A sitemap that cannot be made answers 503 with Retry-After, never a 500 (a crawler slows down and
// comes back; a 500 counts against the crawl rate), says why in x-ajar-reason, and logs the reason on the server.

/** Why a sitemap could not be made, in one word: timeout, database or error. */
export function busyReason(e: unknown): 'timeout' | 'database' | 'error' {
  const x = e as { message?: unknown; code?: unknown } | null;
  const m = String(x?.message ?? e ?? '');
  if (x?.code === '57014' || /statement timeout|canceling statement|gave up|timed? ?out|did not answer in time/i.test(m)) return 'timeout';
  if (typeof x?.code === 'string' && /^([0-9A-Z]{5}|PGRST\d+)$/.test(x.code)) return 'database';
  return 'error';
}
export function busyXml(retryAfter = 120, reason?: string): Response {
  return new Response('Busy, try again shortly', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'retry-after': String(retryAfter), ...(reason ? { 'x-ajar-reason': reason } : {}) } });
}
export async function guarded(make: () => Promise<Response>, path = '/sitemap.xml'): Promise<Response> {
  try { return await make(); } catch (e) {
    const reason = busyReason(e);
    console.error(`sitemap ${path} failed: ${reason}: ${String((e as Error)?.message ?? e).replace(/\s+/g, ' ').slice(0, 300)}`);
    return busyXml(120, reason);
  }
}
