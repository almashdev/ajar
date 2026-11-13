import { H, verifySignature, type KeyRing } from './sign.ts';
import { apiError, CONTRACT, envelope, parseLimit, type ErrorStatus } from './envelope.ts';
import { verifyActor, type Actor } from './actor.ts';
import type { HubKeys } from '../sso/verify.ts';

// The shared parts of the business API contract (spec section 7): signature check, actor, rate limit, envelope, headers.
// A business registers its routes; the kit does everything around them.
//
//   const internal = createInternalHandler({ slug, schemaMarker, keys, hubKeys, routes: { 'GET /health': ..., } });
//   // app/internal/[...path]/route.ts:  export const GET = (req) => internal(req); export const POST = GET;

export class ApiFailure extends Error {
  readonly status: ErrorStatus;
  readonly code: string;
  constructor(status: ErrorStatus, code: string, message: string) { super(message); this.status = status; this.code = code; }
}
export const notSupported = () => new ApiFailure(404, 'not_supported', 'This business does not support that.');

export interface RouteContext {
  req: Request; url: URL; params: Record<string, string>; keyId: string; requestId: string; actor: Actor | null;
  limit: number; cursor: string | null; body: unknown; idempotencyKey: string | null;
  /** The raw body text (already read for the signature). */ rawBody: string;
}
export interface RouteResult { data: unknown; next_cursor?: string | null }
export interface Route {
  /** The route needs an actor (reads for a page a person is looking at, and every action). */
  actor?: boolean;
  /** Roles that may call it; checked against the actor's role. Omit for no role restriction beyond the actor. */
  roles?: readonly string[];
  handle(ctx: RouteContext): Promise<RouteResult | Response>;
}

export interface InternalOptions {
  slug: string;
  schemaMarker: string;
  /** Key ids this app accepts (hub_to_biz), possibly two during a rotation. Missing secret: fails closed. */
  keys: KeyRing;
  hubKeys: HubKeys;
  /** Routes by "METHOD /path" below /internal/v1, `:name` segments become params. */
  routes: Readonly<Record<string, Route>>;
  /** Requests per minute per key id (default 600). */
  rateLimitPerMinute?: number;
  now?: () => number;
}

const PREFIX = '/internal/v1';

export function createInternalHandler(o: InternalOptions): (req: Request) => Promise<Response> {
  const compiled = Object.entries(o.routes).map(([k, route]) => {
    const [method, path] = k.split(' ') as [string, string];
    const names: string[] = [];
    const re = new RegExp('^' + path.replace(/:([a-z_]+)/gi, (_m, n: string) => { names.push(n); return '([^/]+)'; }) + '$');
    return { method, re, names, route };
  });
  const limiter = new Map<string, { start: number; n: number }>();
  const max = o.rateLimitPerMinute ?? 600;
  const now = o.now ?? Date.now;
  const base = { 'x-almash-schema': o.schemaMarker, 'x-almash-contract': CONTRACT, 'cache-control': 'no-store', 'content-type': 'application/json; charset=utf-8' };
  const json = (status: number, body: unknown, extra: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { ...base, ...extra } });
  const fail = (status: ErrorStatus, code: string, message: string, extra: Record<string, string> = {}) => json(status, apiError(code, message), extra);

  return async function handle(req: Request): Promise<Response> {
    try {
      const url = new URL(req.url);
      if (!url.pathname.startsWith(PREFIX + '/') && url.pathname !== PREFIX) return fail(404, 'not_found', 'Not found.');
      const path = url.pathname.slice(PREFIX.length) || '/';
      const rawBody = req.method === 'GET' || req.method === 'HEAD' ? '' : await req.text();
      // 1. signature (path-and-query exactly as received)
      const sig = verifySignature({ headers: (n) => req.headers.get(n), method: req.method, pathAndQuery: url.pathname + url.search, body: rawBody, keys: o.keys, now: now() });
      if (!sig.ok) return fail(401, 'unauthorized', 'The request signature is not valid.');
      // 2. rate limit per key id
      const t = now();
      const w = limiter.get(sig.keyId);
      if (!w || t - w.start >= 60_000) limiter.set(sig.keyId, { start: t, n: 1 });
      else if (++w.n > max) return fail(429, 'rate_limited', 'Too many requests.', { 'retry-after': String(Math.max(1, Math.ceil((w.start + 60_000 - t) / 1000))) });
      // 3. route
      const hit = compiled.find((c) => c.method === req.method && c.re.test(path));
      if (!hit) return fail(404, 'not_found', 'Not found.');
      const m = hit.re.exec(path)!;
      const params = Object.fromEntries(hit.names.map((n, i) => [n, decodeURIComponent(m[i + 1]!)]));
      // 4. actor
      let actor: Actor | null = null;
      const actorHeader = req.headers.get(H.actor);
      if (actorHeader) {
        actor = await verifyActor(actorHeader, { slug: o.slug, keys: o.hubKeys, now: t });
        if (!actor) return fail(401, 'unauthorized', 'The actor token is not valid.');
      }
      if (hit.route.actor && !actor) return fail(401, 'actor_required', 'This call needs an actor.');
      if (hit.route.roles && (!actor || !hit.route.roles.includes(actor.role))) return fail(403, 'forbidden', 'That role may not do this.');
      let body: unknown = null;
      if (rawBody) { try { body = JSON.parse(rawBody); } catch { return fail(400, 'bad_request', 'The body is not valid JSON.'); } }
      const out = await hit.route.handle({ req, url, params, keyId: sig.keyId, requestId: req.headers.get(H.req) ?? crypto.randomUUID(), actor,
        limit: parseLimit(url.searchParams.get('limit')), cursor: url.searchParams.get('cursor'), body, rawBody, idempotencyKey: req.headers.get('idempotency-key') });
      if (out instanceof Response) return out;
      return json(200, envelope(out.data, out.next_cursor ?? null, new Date(t)));
    } catch (e) {
      if (e instanceof ApiFailure) return fail(e.status, e.code, e.message);
      return fail(503, 'unavailable', 'The service could not answer now.');
    }
  };
}

/** The `GET /health` payload every business serves (no actor needed). */
export function healthPayload(o: { slug: string; version: string; schema: string; dbSchema: string; now?: Date }) {
  return { ok: o.schema === o.dbSchema || Number(o.schema) < Number(o.dbSchema), biz: o.slug, version: o.version, schema: o.schema, db_schema: o.dbSchema, contract: CONTRACT, time: (o.now ?? new Date()).toISOString() };
}

/** Idempotency for `POST /actions`: the same key replayed within 24 hours returns the first answer and does nothing. */
export interface IdempotencyStore { get(key: string): Promise<unknown | undefined>; put(key: string, answer: unknown, ttlSeconds: number): Promise<void> }
export class MemoryIdempotency implements IdempotencyStore {
  private m = new Map<string, { v: unknown; until: number }>();
  async get(k: string) { const e = this.m.get(k); return e && e.until > Date.now() ? e.v : undefined; }
  async put(k: string, v: unknown, ttl: number) { this.m.set(k, { v, until: Date.now() + ttl * 1000 }); }
}
export async function once<T>(store: IdempotencyStore, key: string | null, run: () => Promise<T>): Promise<T> {
  if (!key) throw new ApiFailure(400, 'idempotency_key_required', 'Idempotency-Key header is required.');
  const prior = await store.get(key);
  if (prior !== undefined) return prior as T;
  const answer = await run();
  await store.put(key, answer, 24 * 3600);
  return answer;
}

/** The v1 staff actions every business implements (spec 7.5) and their rules. */
export const REQUIRED_ACTIONS = ['todo.close', 'todo.assign', 'todo.snooze', 'lead.assign', 'lead.note', 'lead.status', 'order.note'] as const;
export const MAX_SNOOZE_DAYS = 7;
export const MAX_NOTE_CHARS = 2000;
