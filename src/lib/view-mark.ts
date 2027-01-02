// The front of the act-as cookie while an Admin only looks at an account: the proxy turns uploads and other writes away before a route
// runs. Taking it off gains nothing: the hash of the whole value is what the database knows, and it refuses every write by itself.
export const VIEW_MARK = 'view.';

/** Who acts as or looks at a member in this browser. ended: the cookie says that somebody looks, and the database does not confirm it. */
export type Look = { account_id: string; staff_id: string; /** only looks: no call may write */ view?: boolean; ended?: boolean; /** the page is one of the staff portal */ staffPage?: boolean } | null;
/** The fields of a call for a member while somebody acts or looks; null: refuse the call. A look that ended, or that could not be checked,
 *  never falls back to an open call: the person believes that nothing they press counts. */
export function lookFields(x: Look, p: Record<string, unknown>): Record<string, unknown> | null {
  if (!x) return p;
  if (x.ended) return x.staffPage && !p.account_id ? p : null;
  if (x.view) return !x.staffPage || x.account_id === p.account_id ? { ...p, _view_as: x.staff_id, _view_account: x.account_id } : p;
  return x.account_id === p.account_id ? { ...p, _act_as: x.staff_id } : p;
}
