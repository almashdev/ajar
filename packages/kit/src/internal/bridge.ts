import { ApiFailure } from './handler.ts';
import type { Shape } from './schemas.ts';

// The hub's admin bridge (additive to contract v1, spec 7.2 "new endpoints stay in v1"):
//   GET  /approvals            everything this business holds for an Admin decision, in one shape
//   POST /actions              approval.approve | approval.decline (decline needs a reason)
//   GET  /door/catalog         the door names this business lets the hub call, by area
//   POST /door                 { call, name, params } run through the business's own app.door with the actor
// Every call runs as the actor (the hub-signed staff token), through the business's own door and role rules, and
// writes the business's audit log with via: 'hub'. Money never moves from the hub (D7): an approval that moves money
// carries money: true and decide: 'portal', and the business refuses it here with 409 decide_in_portal.

export const APPROVAL: Shape = {
  id: 's', kind: 's', title: 's', detail: 's?', amount_cents: 'i?', currency: 's?', money: 'b', decide: 's',
  role: 's?', requested_by: 's?', url: 's', raised_at: 't', due_at: 't?'
};
export const APPROVAL_KINDS = [
  'social_post', 'content', 'review', 'review_reply', 'quote', 'application', 'hire', 'listing', 'change', 'claim',
  'id_check', 'refund', 'payout', 'commission', 'charge', 'expense', 'reimbursement', 'booking_request', 'bug_report', 'other'
] as const;
export type ApprovalKind = (typeof APPROVAL_KINDS)[number];
/** Kinds that always move money: listed in the hub, decided only in the business's own portal (D7). */
export const MONEY_APPROVAL_KINDS: readonly ApprovalKind[] = ['refund', 'payout', 'commission', 'charge', 'expense', 'reimbursement'];
export const APPROVAL_ACTIONS = ['approval.approve', 'approval.decline'] as const;
export const MAX_REASON_CHARS = 1000;
export const DOOR_CALLS = ['staff_read', 'staff_do', 'ops_read', 'ops_do', 'admin_read', 'admin_do'] as const;
export const DOOR_CATALOG_ROW: Shape = { call: 's', name: 's', area: 's', label: 's', path: 's?' };

export interface ApprovalDecision { id: string; approve: boolean; reason: string | null }

/** An `approval.*` body from POST /actions, checked; null when the action is not an approval one. */
export function parseApprovalAction(body: unknown): ApprovalDecision | null {
  const b = (body ?? {}) as { action?: unknown; target?: { id?: unknown }; reason?: unknown; params?: { reason?: unknown } };
  if (typeof b.action !== 'string' || !b.action.startsWith('approval.')) return null;
  if (!(APPROVAL_ACTIONS as readonly string[]).includes(b.action)) throw new ApiFailure(400, 'bad_request', 'Unknown approval action.');
  const id = b.target?.id;
  if (typeof id !== 'string' || !/^[a-z_]{2,20}:[A-Za-z0-9_-]{1,64}$/.test(id)) throw new ApiFailure(400, 'bad_request', 'The approval id is not valid.');
  if ((MONEY_APPROVAL_KINDS as readonly string[]).includes(id.split(':')[0]!)) throw new ApiFailure(409, 'decide_in_portal', 'This moves money, so it is decided in the business portal.');
  const raw = typeof b.reason === 'string' ? b.reason : typeof b.params?.reason === 'string' ? b.params.reason : '';
  const reason = raw.trim().slice(0, MAX_REASON_CHARS) || null;
  const approve = b.action === 'approval.approve';
  if (!approve && (!reason || reason.length < 3)) throw new ApiFailure(422, 'reason_required', 'Say why it is declined.');
  return { id, approve, reason };
}

/** A POST /door body, checked (names are checked again against the business's allow-list in its database). */
export function parseDoorCall(body: unknown): { call: (typeof DOOR_CALLS)[number]; name: string; params: Record<string, unknown> } {
  const b = (body ?? {}) as { call?: unknown; name?: unknown; params?: unknown };
  if (typeof b.call !== 'string' || !(DOOR_CALLS as readonly string[]).includes(b.call)) throw new ApiFailure(400, 'bad_request', 'Unknown call.');
  if (typeof b.name !== 'string' || !/^[a-z][a-z0-9_]{1,59}$/.test(b.name)) throw new ApiFailure(400, 'bad_request', 'Unknown name.');
  const params = b.params && typeof b.params === 'object' && !Array.isArray(b.params) ? (b.params as Record<string, unknown>) : {};
  if (JSON.stringify(params).length > 20_000) throw new ApiFailure(422, 'too_long', 'The request is too large.');
  for (const k of Object.keys(params)) if (k.startsWith('_')) delete params[k];
  return { call: b.call as (typeof DOOR_CALLS)[number], name: b.name, params };
}

/** A database refusal from the bridge as the API answer: SQLSTATE 42501 forbidden, 42883 not offered, P0003 money. */
export function bridgeFailure(code: string | undefined, message: string): ApiFailure {
  if (code === '42501') return new ApiFailure(403, 'forbidden', message);
  if (code === '42883') return new ApiFailure(404, 'not_supported', message);
  if (code === 'P0003') return new ApiFailure(409, 'decide_in_portal', message);
  if (code === 'P0002') return new ApiFailure(404, 'not_found', message);
  return new ApiFailure(422, 'refused', message);
}
