// What the Node entry (or an edge worker) answers a crawler before the app loads. No imports: it runs in the Node entry,
// in a worker and in the unit tests.
//
// - SEO tools and scrapers (no visitor comes from them, and some ignore robots.txt): 403, a day in the browser's and
//   Cloudflare's cache. robots.txt itself stays readable, so a polite one learns it is not welcome.
// - A crawler (a user agent naming itself bot, crawler or spider) on a portal or sign-in page: 403. robots.txt already
//   keeps them out; those that ignore it no longer cost a render. Never a person, never the API (webhooks, monitors).
// - A crawler on a public page's query-string view (filters, dates, campaign tags) that robots.txt keeps out: 301 to the
//   clean address. People keep their query strings.
// - Optionally a crawler on a page outside the business's crawl scope (programmatic page trees): 403, kept a day.
//
// Business wiring: createShield({ portalSegments, queryViewPattern, outOfScope }).

// No search or AI crawler is named here; only SEO tools and scrapers.
export const BLOCKED_BOT = /AhrefsBot|SemrushBot|MJ12bot|DotBot|DataForSeoBot|BLEXBot|serpstatbot|MegaIndex|SeekportBot|Barkrowler|ImagesiftBot|ZoominfoBot|AwarioBot|magpie-crawler|SiteAuditBot|trendictionbot|MauiBot|LinkpadBot/i;
/** Allowed everywhere but paced at the edge (custom-worker.ts, the CRAWL_RL binding): it crawls hardest and ignores Crawl-delay. */
export const RATE_LIMITED_BOT = /Bytespider/i;
/** The AI engines' own crawlers (training, grounding and answers): never kept to the crawl scope by the month's guard. */
export const AI_CRAWLER = /GPTBot|OAI-SearchBot|ChatGPT-User|ClaudeBot|Claude-User|Claude-SearchBot|anthropic-ai|PerplexityBot|Perplexity-User|Google-Extended|GoogleOther|Applebot|CCBot|Amazonbot|meta-externalagent|meta-webindexer|meta-externalfetcher|FacebookBot|DuckAssistBot|Bytespider|YouBot|cohere-ai|cohere-training-data-crawler|MistralAI-User|PhindBot|Diffbot|Amzn-SearchBot|Amzn-User|Gemini-Deep-Research|Google-CloudVertexBot/i;
/** A user agent that says it is a crawler. Not a headless browser or a script (the e2e tests and uptime checks are never
 *  refused here). A chat app's link preview that calls itself a bot (Slackbot, TelegramBot) gets no preview of a portal
 *  page, which shows nothing to a stranger anyway. */
export const CRAWLER = /bot\b|bot\/|crawler|spider|slurp/i;

export type Shield = { kind: 'pass' } | { kind: 'refuse'; reason: 'blocked' | 'portal' | 'scope' } | { kind: 'redirect'; location: string };

/** The AI crawlers a business may keep to its crawl scope on programmatic pages. Applebot here also matches Applebot-Extended. */
export const AI_SCOPED = /GPTBot|OAI-SearchBot|ClaudeBot|Claude-SearchBot|anthropic-ai|PerplexityBot(?!-User)|Google-Extended|GoogleOther|Applebot|CCBot|Amazonbot|Amzn-SearchBot|meta-externalagent|meta-webindexer|FacebookBot|DuckAssistBot|Bytespider|YouBot|cohere-ai|cohere-training-data-crawler|PhindBot|Diffbot|YandexAdditional/i;
export const SEARCH_CRAWLER = /Googlebot|Google-InspectionTool|Storebot-Google|AdsBot-Google|Mediapartners-Google|Google-CloudVertexBot|Gemini-Deep-Research|bingbot|BingPreview|msnbot|DuckDuckBot|DuckAssistBot|Applebot(?!-Extended)|OAI-SearchBot|ChatGPT-User|Claude-SearchBot|Claude-User|PerplexityBot|Perplexity-User|Meta-ExternalFetcher|Amzn-SearchBot|Amzn-User|MistralAI-User|YandexBot/i;
export const isSearchCrawler = (ua: string | null | undefined): boolean => !!ua && SEARCH_CRAWLER.test(ua);

/** Whether a user agent says it is a crawler (custom-worker.ts reads the search scope flag only for one). */
export const isCrawler = (ua: string | null | undefined): boolean => !!ua && CRAWLER.test(ua);

/** Business wiring of the shield. */
export interface ShieldConfig {
  /** Portal and sign-in pages, by first path segment (the pages a crawler has no use for): admin, staff, sign-in... */
  portalSegments: readonly string[];
  /** The public trees whose query-string views robots.txt keeps out (a crawler there is sent to the clean address). */
  queryViewPattern?: RegExp;
  /** Refuse the SEO tools and scrapers of BLOCKED_BOT (kit 0.1.7: off by default, the owner restricts no crawler). */
  refuseSeoTools?: boolean;
  /** Pages outside the crawl scope (programmatic trees). Used only when `core` is true. */
  outOfScope?: (path: string) => boolean;
}

export const DEFAULT_PORTAL_SEGMENTS = ['admin', 'staff', 'account', 'sign-in', 'create-account', 'reset-password', 'update-password', 'two-step', 'choose-portal', 'read-only', 'sso'] as const;

export function createShield(cfg: ShieldConfig) {
  const portal = new Set(cfg.portalSegments);
  function shield(method: string, url: string, ua: string | null | undefined, core = false): Shield {
    if (!ua || (method !== 'GET' && method !== 'HEAD')) return { kind: 'pass' };
    const u = new URL(url);
    const path = u.pathname;
    if (path === '/robots.txt' || path.startsWith('/api/') || path.startsWith('/_next/') || path.startsWith('/internal/')) return { kind: 'pass' };
    if (cfg.refuseSeoTools && BLOCKED_BOT.test(ua)) return { kind: 'refuse', reason: 'blocked' };
    if (!CRAWLER.test(ua)) return { kind: 'pass' };
    if (portal.has(path.split('/')[1] ?? '')) return { kind: 'refuse', reason: 'portal' };
    if (core && cfg.outOfScope?.(path)) return { kind: 'refuse', reason: 'scope' };
    if (u.search && cfg.queryViewPattern?.test(path)) {
      // Next.js's own RSC fetches carry _rsc; a crawler never sends it, but leave them alone
      if ([...u.searchParams.keys()].every((k) => k === '_rsc')) return { kind: 'pass' };
      return { kind: 'redirect', location: `${u.origin}${path}` };
    }
    return { kind: 'pass' };
  }
  /** Whether this crawler is kept to the crawl scope on an out-of-scope page: any crawler when `coreFlag()` says so,
   *  and a crawler that is not a search or AI crawler while `guardFlag()` (a usage guard) is on. */
  async function keptToScope(ua: string | null | undefined, path: string, coreFlag: () => Promise<boolean>, guardFlag: () => Promise<boolean> = async () => false): Promise<boolean> {
    if (!isCrawler(ua) || !cfg.outOfScope?.(path)) return false;
    if (!isSearchCrawler(ua) && !AI_CRAWLER.test(ua!) && (await guardFlag())) return true;
    return coreFlag();
  }
  return { shield, keptToScope };
}

/** The response for a shield answer other than pass. */
export function shieldResponse(s: Exclude<Shield, { kind: 'pass' }>, headers: Record<string, string>): Response {
  if (s.kind === 'redirect') return new Response(null, { status: 301, headers: { location: s.location, 'cache-control': 'public, max-age=86400', ...headers } });
  return new Response('Not available to crawlers. See /robots.txt.', { status: 403, headers: {
    'content-type': 'text/plain; charset=utf-8', 'x-robots-tag': 'noindex', 'cache-control': `public, max-age=${s.reason === 'portal' ? 3600 : 86400}`, ...headers } });
}
