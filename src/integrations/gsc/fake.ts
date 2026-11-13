// A stand-in for Google's Search Console API, for local runs and tests (never in production): the same addresses the
// kit's sync calls, answered from the paths it is given, with figures that depend only on the path (so a test can
// assert them).
const n = (s: string) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 9973; return h; };
export function fakeGscFetch(origin: string, paths: () => Promise<string[]>): typeof fetch {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const host = new URL(origin).hostname;
    if (url.endsWith('/oauth2.googleapis.com/token') || url.includes('oauth2.googleapis.com/token')) return json({ access_token: 'fake-access-token' });
    if (url.endsWith('/webmasters/v3/sites')) return json({ siteEntry: [{ siteUrl: `sc-domain:${host.replace(/^www\./, '')}`, permissionLevel: 'siteOwner' }] });
    if (url.includes('/searchAnalytics/query')) {
      const body = JSON.parse(String(init?.body ?? '{}')) as { dimensions?: string[] };
      const dims = body.dimensions ?? [];
      const rows = (await paths()).map((p) => { const impressions = 20 + (n(p) % 180), clicks = Math.floor(impressions / 12); return { p, clicks, impressions, ctr: clicks / impressions, position: 3 + (n(p) % 20) }; });
      if (!dims.length) { const c = rows.reduce((a, r) => a + r.clicks, 0), i = rows.reduce((a, r) => a + r.impressions, 0); return json({ rows: rows.length ? [{ keys: [], clicks: c, impressions: i, ctr: i ? c / i : 0, position: 9.5 }] : [] }); }
      if (dims.length === 1) return json({ rows: rows.map((r) => ({ keys: [`${origin}${r.p}`], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position })) });
      return json({ rows: rows.map((r) => ({ keys: [`${origin}${r.p}`, `rent ${r.p.split('/').filter(Boolean).pop()?.replace(/-/g, ' ') ?? 'things'} near me`], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position })) });
    }
    if (url.includes('/sitemaps/')) return json({});
    if (url.includes('urlInspection')) return json({ inspectionResult: { indexStatusResult: { coverageState: 'Submitted and indexed', verdict: 'PASS', sitemap: [`${origin}/sitemap.xml`], lastCrawlTime: '2026-11-01T00:00:00Z' } } });
    return json({ error: { message: 'not found' } }, 404);
  }) as typeof fetch;
}
