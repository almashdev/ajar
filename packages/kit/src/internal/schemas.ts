// The documented shape of every v1 endpoint (spec 7.3), as data. The conformance test checks live responses against
// these; a business can import them to type its handlers. Field kinds: s string, n number, b boolean, t ISO time,
// i integer, o object, a array; a trailing "?" means nullable/optional.

export type Kind = 's' | 'n' | 'i' | 'b' | 't' | 'o' | 'a' | 's?' | 'n?' | 'i?' | 'b?' | 't?' | 'o?' | 'a?';
export type Shape = Readonly<Record<string, Kind>>;

export const HEALTH: Shape = { ok: 'b', biz: 's', version: 's', schema: 's', db_schema: 's', contract: 's', time: 't' };
export const META: Shape = { biz: 's', name: 's', roles: 'a', order_kinds: 'a', lead_statuses: 'a', order_statuses: 'a', actions: 'a', metrics: 'a' };
export const CHANGES: Shape = { todos: 'a', alerts: 'a', activity: 'a', counts: 'o' };
export const TODO: Shape = { id: 's', kind: 's', title: 's', detail: 's?', priority: 's', due_at: 't?', role: 's?', assignee_staff_id: 's?', status: 's', url: 's?', opened_at: 't', closed_at: 't?' };
export const ALERT: Shape = { id: 's', severity: 's', title: 's', detail: 's?', role: 's?', url: 's?', raised_at: 't', cleared_at: 't?' };
export const ACTIVITY: Shape = { id: 's', at: 't', actor_staff_id: 's?', actor_label: 's', verb: 's', object_kind: 's', object_id: 's', summary: 's', url: 's?' };
export const LEAD: Shape = { id: 's', created_at: 't', status: 's', source: 's?', name: 's?', has_email: 'b', has_phone: 'b', assignee_staff_id: 's?', last_contact_at: 't?', next_step: 's?', value_cents: 'i?', currency: 's?', customer_id: 's?', url: 's?' };
export const ORDER: Shape = { id: 's', kind: 's', number: 's', status: 's', status_group: 's', placed_at: 't', starts_at: 't?', ends_at: 't?', customer_id: 's?', customer_name: 's?', total_cents: 'i', paid_cents: 'i', balance_cents: 'i', currency: 's', assignee_staff_id: 's?', url: 's?' };
export const MONEY_DAY: Shape = { day: 's', currency: 's', gross_cents: 'i', refunds_cents: 'i', fees_cents: 'i', net_cents: 'i', payouts_cents: 'i', outstanding_cents: 'i', orders_count: 'i', average_order_cents: 'i', by_method: 'o' };
export const MONEY_SUMMARY: Shape = { currency: 's', gross_cents: 'i', refunds_cents: 'i', fees_cents: 'i', net_cents: 'i', payouts_cents: 'i', outstanding_cents: 'i', orders_count: 'i', average_order_cents: 'i', by_method: 'o' };
export const CUSTOMER_CHANGE: Shape = { id: 's', kind: 's', name: 's?', email: 's?', email_verified: 'b', phone: 's?', phone_verified: 'b', updated_at: 't', deleted: 'b' };
export const CUSTOMER: Shape = { id: 's', kind: 's', name: 's?', since: 't?', orders_count: 'i', lifetime_cents: 'i', currency: 's', last_order_at: 't?', open_orders: 'i', consent: 'o', flags: 'a', url: 's?' };
export const STAFF: Shape = { staff_id: 's', role: 's', functions: 'a', last_active_at: 't?', open_todos: 'i', on_shift: 'b' };

export const STATUS_GROUPS = ['new', 'active', 'waiting', 'done', 'cancelled'] as const;
export const ORDER_KINDS = ['order', 'job', 'slot_booking', 'rental', 'booking', 'enquiry'] as const;

/** Money is cents + currency; a key ending _cents must be an integer. Returns the problems found (empty when it conforms). */
export function checkShape(value: unknown, shape: Shape, where = 'row'): string[] {
  const problems: string[] = [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [`${where}: not an object`];
  const o = value as Record<string, unknown>;
  for (const [k, kind] of Object.entries(shape)) {
    const nullable = kind.endsWith('?');
    const base = kind.replace('?', '');
    const v = o[k];
    if (v === undefined) { if (!nullable) problems.push(`${where}.${k}: missing`); continue; }
    if (v === null) { if (!nullable) problems.push(`${where}.${k}: null`); continue; }
    const ok = base === 's' ? typeof v === 'string'
      : base === 'n' ? typeof v === 'number' && Number.isFinite(v)
      : base === 'i' ? Number.isInteger(v)
      : base === 'b' ? typeof v === 'boolean'
      : base === 't' ? typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) && !Number.isNaN(Date.parse(v))
      : base === 'o' ? typeof v === 'object' && !Array.isArray(v)
      : Array.isArray(v);
    if (!ok) problems.push(`${where}.${k}: expected ${base}`);
  }
  for (const k of Object.keys(o)) if (k.endsWith('_cents') && o[k] !== null && !Number.isInteger(o[k])) problems.push(`${where}.${k}: cents must be an integer`);
  return problems;
}
