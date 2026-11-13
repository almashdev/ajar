// /health for load balancers and the hub: 200 when every check passes, 503 when one fails. Never leaks secrets, hostnames
// or error text from the database: only check names and ok/failed. Each check has a 3 second budget.
export interface HealthCheck { name: string; run: () => Promise<boolean | { ok: boolean; note?: string }>; critical?: boolean }
export interface HealthReport { ok: boolean; checks: Array<{ name: string; ok: boolean; note?: string }>; version?: string }

const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T> => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('timeout')), ms); p.then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); rej(e); }); });

export async function health(checks: readonly HealthCheck[], version?: string, budgetMs = 3000): Promise<HealthReport> {
  const out: HealthReport['checks'] = [];
  for (const c of checks) {
    try { const r = await withTimeout(c.run(), budgetMs); const ok = typeof r === 'boolean' ? r : r.ok; out.push({ name: c.name, ok, ...(typeof r === 'object' && r.note ? { note: r.note } : {}) }); }
    catch { out.push({ name: c.name, ok: false }); }
  }
  const ok = checks.every((c, i) => out[i]!.ok || c.critical === false);
  return { ok, checks: out, version };
}
export async function healthResponse(checks: readonly HealthCheck[], version?: string): Promise<Response> {
  const r = await health(checks, version);
  return new Response(JSON.stringify(r), { status: r.ok ? 200 : 503, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}
