import { createInternalHandler, healthPayload, ApiFailure, REQUIRED_ACTIONS, type Route, type RouteContext } from '@almash/kit/src/internal/handler.ts';
import { decodeCursor, page } from '@almash/kit/src/internal/envelope.ts';
import { textStopsRoute } from '@almash/kit/src/comms/text-stops.ts';
import { callStepsRoute } from '@almash/kit/src/internal/call-steps.ts';
import { APPROVAL_ACTIONS, bridgeFailure, parseApprovalAction, parseDoorCall } from '@almash/kit/src/internal/bridge.ts';
import { api, Refusal, repo } from '@/lib/db/repo';
import { env, SLUG } from '@/lib/env';
import { SCHEMA_MARKER } from '@/lib/schema-marker';
import { hubKeys } from '@/integrations/hub';
import { liveMap } from '@/server/live-map';
import { ROLES, ROLE_WORDS } from '@/server/staff';

// The hub contract, v1 (orders kind `rental`). The kit checks the signature, the actor, the rate limit and the
// envelope; each route here is one read model in the database (app.api int_*), one query per list.
export const dynamic = 'force-dynamic';
type Row = Record<string, unknown>;
const MONEY_ROLES = ['admin', 'finance'];
const LEAD_STATUSES = ['new', 'contacted', 'qualified', 'quoted', 'won', 'lost', 'spam'];
const ORDER_STATUSES = ['new', 'needs_info', 'accepted', 'confirmed', 'declined', 'cancelled', 'expired'];

const q = (c: RouteContext, ...keys: string[]): Row => Object.fromEntries(keys.map((k) => [k, c.url.searchParams.get(k)]).filter(([, v]) => v !== null && v !== ''));
/** A keyset list: limit+1 rows from the database, paged by (time, id). */
function list(name: string, at: string, id: string, filters: string[] = []): Route {
  return { async handle(c) {
    const cur = decodeCursor<{ at: string; id: string }>(c.cursor);
    const rows = await api<Row[]>(name, { ...q(c, ...filters), limit: c.limit, ...(cur ? { cursor_at: cur.at, cursor_id: cur.id } : {}) });
    const p = page(rows, c.limit, (last) => ({ at: last[at], id: last[id] }));
    return { data: p.rows, next_cursor: p.next };
  } };
}
const dates = (c: RouteContext) => {
  const from = c.url.searchParams.get('from') ?? '', to = c.url.searchParams.get('to') ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new ApiFailure(400, 'bad_request', 'Give from and to as dates.');
  return { from, to };
};
const salesOnly = (c: RouteContext): Row => (c.actor?.role === 'marketing' ? { only_owner: c.actor.staff_id } : {});
const refusal = (e: unknown): never => {
  if (e instanceof Refusal) throw new ApiFailure(e.code === '23P01' ? 409 : e.code === '42501' ? 403 : e.code === '42883' ? 404 : 422, e.code === '23P01' ? 'conflict' : e.code === '42501' ? 'forbidden' : e.code === '42883' ? 'not_supported' : 'refused', e.message);
  throw e;
};

const routes: Record<string, Route> = {
  'GET /health': { async handle() {
    const db = await api<{ db_schema: number }>('health');
    return { data: healthPayload({ slug: SLUG, version: env('APP_VERSION') ?? env('BUILD_VERSION') ?? 'dev', schema: SCHEMA_MARKER, dbSchema: String(db.db_schema).padStart(4, '0') }) };
  } },
  'GET /meta': { async handle() {
    return { data: { biz: SLUG, name: 'Ajar',
      roles: ROLES.map((r) => ({ role: r, label: ROLE_WORDS[r], description: r === 'trust_safety' ? 'Live rentals, pickups, returns, damage and disputes' : r === 'support' ? 'Requests, accounts, listings and payment questions' : `${ROLE_WORDS[r]} work`, is_admin: r === 'admin', functions: [] })),
      hub_role_map: { admin: 'admin', service: 'support', field: 'trust_safety', finance: 'finance', sales: 'marketing' },
      order_kinds: ['rental'], lead_statuses: LEAD_STATUSES, order_statuses: ORDER_STATUSES,
      actions: [...REQUIRED_ACTIONS, ...APPROVAL_ACTIONS].map((a) => ({ action: a, target_kind: a.split('.')[0], roles: [...ROLES], money: false })),
      metrics: ['open_todos', 'open_leads', 'open_orders', 'unanswered', 'listings_review', 'listers_pending'] } };
  } },
  'GET /changes': { async handle(c) {
    const cur = decodeCursor<{ since: string }>(c.cursor);
    const asOf = new Date().toISOString();
    const [data, approvals] = await Promise.all([api<Row>('int_changes', cur ? { since: cur.since } : {}), api<unknown[]>('int_approvals')]);
    return { data: { ...data, approvals }, next_cursor: Buffer.from(JSON.stringify({ since: asOf })).toString('base64url') };
  } },
  'GET /todos': list('int_todos', 'opened_at', 'id', ['status', 'assignee', 'role']),
  'GET /alerts': list('int_alerts', 'raised_at', 'id', ['open']),
  'GET /activity': { async handle(c) {
    const cur = decodeCursor<{ id: string }>(c.cursor);
    const rows = await api<Row[]>('int_activity', { limit: c.limit, ...(cur ? { cursor_id: cur.id } : {}) });
    const p = page(rows, c.limit, (last) => ({ id: last.id }));
    return { data: p.rows, next_cursor: p.next };
  } },
  // r44 port (0022): a person who works Sales (the marketing role here) reads only their own leads, through the hub too
  'GET /leads': { async handle(c) {
    const cur = decodeCursor<{ at: string; id: string }>(c.cursor);
    const rows = await api<Row[]>('int_leads', { ...q(c, 'status', 'assignee', 'q', 'from', 'to'), ...salesOnly(c), limit: c.limit, ...(cur ? { cursor_at: cur.at, cursor_id: cur.id } : {}) });
    const p = page(rows, c.limit, (last) => ({ at: last.created_at, id: last.id }));
    return { data: p.rows, next_cursor: p.next };
  } },
  'GET /leads/:id': { actor: true, roles: ['admin', 'support', 'marketing'], async handle(c) {
    const row = await api<Row | null>('int_lead', { id: c.params.id, ...salesOnly(c) });
    if (!row) throw new ApiFailure(404, 'not_found', 'That lead was not found.');
    return { data: row };
  } },
  'GET /orders': list('int_orders', 'placed_at', 'id', ['status', 'from', 'to', 'q', 'customer_id']),
  'GET /orders/:id': { async handle(c) {
    const row = await api<Row | null>('int_order', { id: c.params.id });
    if (!row) throw new ApiFailure(404, 'not_found', 'That order was not found.');
    return { data: row };
  } },
  'GET /money/summary': { actor: true, roles: MONEY_ROLES, async handle(c) { return { data: (await api<{ summary: Row }>('int_money', dates(c))).summary }; } },
  'GET /money/days': { async handle(c) { return { data: (await api<{ days: Row[] }>('int_money', dates(c))).days }; } },
  'GET /customers/changes': { async handle(c) {
    const cur = decodeCursor<{ at: string; id: string }>(c.cursor);
    const rows = await api<Row[]>('int_customers_changes', { limit: c.limit, ...(cur ? { cursor_at: cur.at, cursor_id: cur.id } : {}) });
    const p = page(rows, c.limit, (last) => ({ at: last.updated_at, id: last.id }));
    return { data: p.rows, next_cursor: p.next };
  } },
  // By id, email or E.164 phone. The shared phone line asks this on every call, so it is one indexed read.
  'GET /customers/lookup': { async handle(c) {
    const p = q(c, 'id', 'email', 'phone');
    if (typeof p.phone === 'string' && !/^\+[1-9]\d{7,14}$/.test(p.phone)) throw new ApiFailure(400, 'bad_request', 'Give the phone number in E.164 form.');
    if (!Object.keys(p).length) throw new ApiFailure(400, 'bad_request', 'Give an id, an email or a phone number.');
    const row = await api<Row | null>('int_customer', p);
    if (!row) throw new ApiFailure(404, 'not_found', 'No customer here has that.');
    return { data: row };
  } },
  // the hub's own Live map: every business on one map, for its Admins (REQ-112)
  'GET /live-map': { actor: true, roles: ['admin'], async handle() { return { data: await liveMap.hub() }; } },
  'GET /staff': { async handle(c) { return { data: (await api<Row[]>('int_staff', { limit: c.limit })).slice(0, c.limit), next_cursor: null }; } },
  'POST /staff/sync': { async handle(c) { try { return { data: await api<Row>('int_staff_sync', (c.body ?? {}) as Row) }; } catch (e) { return refusal(e); } } },
  'POST /staff/revoke': { async handle(c) { return { data: await api<Row>('int_revoke', (c.body ?? {}) as Row) }; } },
  // the shared line's whole STOP list: those people get no marketing email here either (REQ-132)
  'POST /comms/stops': textStopsRoute((numbers) => api('text_stops_set', { numbers })),
  // what our person agreed in a call on the shared line, for the agent who serves that customer (REQ-162)
  'POST /calls/steps': callStepsRoute(async (steps) => (await repo()).rpc('_agent_call_steps', { p: steps }, { schema: 'app', context: { agents: 'call_steps' } })),
  // the hub's admin bridge (kit internal/bridge.ts): approvals, and this business's own door for the names it lists
  'GET /approvals': { actor: true, async handle() { return { data: await api('int_approvals') }; } },
  'GET /door/catalog': { actor: true, async handle() { return { data: await api('int_hub_catalog') }; } },
  'POST /door': { actor: true, async handle(c) {
    const d = parseDoorCall(c.body);
    if (d.call.endsWith('_do') && !c.idempotencyKey) throw new ApiFailure(400, 'idempotency_key_required', 'Idempotency-Key header is required.');
    try { return { data: await api('int_hub_door', { staff_id: c.actor!.staff_id, call: d.call, name: d.name, params: d.params, request_id: c.requestId }) }; }
    catch (e) { if (e instanceof Refusal) throw bridgeFailure(e.code, e.message); throw e; }
  } },
  'POST /actions': { actor: true, async handle(c) {
    if (!c.idempotencyKey) throw new ApiFailure(400, 'idempotency_key_required', 'Idempotency-Key header is required.');
    const ap = parseApprovalAction(c.body);
    if (ap) {
      try { return { data: await api('int_approval_decide', { staff_id: c.actor!.staff_id, id: ap.id, approve: ap.approve, reason: ap.reason, request_id: c.requestId }) }; }
      catch (e) { if (e instanceof Refusal) throw bridgeFailure(e.code, e.message); throw e; }
    }
    const b = (c.body ?? {}) as { action?: string; target?: { kind?: string; id?: string }; params?: Row };
    if (!b.action || !(REQUIRED_ACTIONS as readonly string[]).includes(b.action)) throw new ApiFailure(404, 'not_supported', 'This business does not support that action.');
    try { return { data: await api<Row>('int_action', { key: `${c.actor!.staff_id}:${c.idempotencyKey}`, staff_id: c.actor!.staff_id, action: b.action, target: b.target ?? {}, params: { ...(b.params ?? {}), _request: c.requestId } }) }; }
    catch (e) { return refusal(e); }
  } }
};

let handler: ((req: Request) => Promise<Response>) | null = null;
function h() {
  return (handler ??= createInternalHandler({ slug: SLUG, schemaMarker: SCHEMA_MARKER, hubKeys: hubKeys(),
    keys: { ...(env('INTERNAL_KEY_ID') ? { [env('INTERNAL_KEY_ID')!]: env('INTERNAL_KEY_SECRET') } : {}), ...(env('INTERNAL_KEY_ID_NEXT') ? { [env('INTERNAL_KEY_ID_NEXT')!]: env('INTERNAL_KEY_SECRET_NEXT') } : {}) }, routes }));
}
// behind the proxy the request URL may carry the internal host; the signature covers path and query only
export const GET = (req: Request) => h()(req);
export const POST = GET;
