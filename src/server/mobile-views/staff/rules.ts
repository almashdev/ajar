// Pure rules of the app's staff and Admin views (REQ-094), so node --test covers them.

/** Staff actions that move money (refunds, payouts, payments, credit, the books). They are done on the website only:
 *  no app view may offer one, and staffDoIn refuses them whatever a request says (docs/apps/native-parity.md). */
export const MONEY_ACTIONS: ReadonlySet<string> = new Set(['refund_ask', 'refund_decide', 'deposit_release', 'claim_capture', 'rental_cancel', 'request_confirm',
  'payout_hold', 'payout_bank_verify', 'payout_approve', 'payout_switch', 'wallet_credit', 'ad_credit', 'company_paid', 'ledger_entry', 'ledger_period', 'sale_resolve']);

/** Settings that decide when money leaves or who must approve it: the app shows them, the website changes them. */
export const moneySetting = (key: string): boolean => /^(payout|refund|wallet|ledger)_/.test(key);

/** A request body as the fields of a website action: the action's own control names (_do, _done, $ACTION) never come from it. */
export const fields = (body: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(body).filter(([k]) => !k.startsWith('_') && !k.startsWith('$')));

/** The path and query a signed file link covers, without the signature's own parts, in one fixed order. */
export function canonicalFilePath(u: URL): string {
  const q = new URLSearchParams([...u.searchParams].filter(([k]) => !['st', 'sid', 'exp', 'sig', 'fn'].includes(k)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))).toString();
  return `${u.pathname}${q ? `?${q}` : ''}`;
}
/** A file name the phone can keep: letters, digits, dot, dash and underscore only, with the given extension. */
export function fileName(base: string, ext: string): string {
  const b = base.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 80);
  return `${b || 'file'}.${ext}`;
}
