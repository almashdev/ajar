// Pure rules of the app's staff and Admin views (REQ-094), so node --test covers them.

/** Staff actions that move money (refunds, payouts, payments, credit, the books). They are done on the website only:
 *  no app view may offer one, and staffDoIn refuses them whatever a request says (docs/apps/native-parity.md). */
export const MONEY_ACTIONS: ReadonlySet<string> = new Set(['refund_ask', 'refund_decide', 'deposit_release', 'deposit_change', 'claim_capture', 'rental_cancel', 'request_confirm',
  'payout_hold', 'payout_bank_verify', 'payout_approve', 'payout_switch', 'payout_release', 'payout_cancel', 'wallet_credit', 'ad_credit', 'company_paid', 'ledger_entry', 'ledger_period', 'sale_resolve', 'etransfer_record', 'bank_receipt_settle', 'bank_receipt_switch', 'etransfer_declined', 'payment_fix', 'payment_hand', 'invoice_do', 'statement_do', 'expense_do', 'gift_card_void', 'lead_finder_do']);

/** Settings the app may change. An allow list, so a new money setting is website only until someone adds it here. Everything
 *  else (money, deposits, fees, payouts, refunds, credit) is shown in the app and changed on the website. */
const APP_SETTINGS = /^(brand_name|launch_market|support_email|email_from_name|digest_hour|notify_digest_hour|data_check_later_hours|delivery_max_km|compare_max|cart_max_rentals|addons_max|featured_max_per_category|home_personal_on|home_rail_size|hot_visitor_score|lead_unassigned_minutes|offer_expiry_hours|extension_answer_hours|extension_pay_hours|later_return_max_hours|claim_answer_days|reminder_hours_before|report_idle_days|request_expiry_hours|request_max_days|hold_dates_hours|return_window_hours|turnaround_max_days|id_retention_days|id_valid_days|(health|ical|listing_min|listing_max_(files|photos)|privacy|review|rfq|risk|seo|slow_page|social|texts_urgent)(_[a-z0-9_]+)?)$/;
export const websiteOnlySetting = (key: string): boolean => !APP_SETTINGS.test(key);

/** A URL segment of an app view: no dot segments and nothing that could move the page reader off its route. */
export const badSegment = (s: string): boolean => s === '.' || s === '..' || /[/\\?#%]/.test(s);

/** A request body as the fields of a website action: the action's own control names (_do, _done, $ACTION) never come from it. */
export const fields = (body: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(body).filter(([k]) => !k.startsWith('_') && !k.startsWith('$')));

/** The path and query a signed file link covers, without the signature's own parts, in one fixed order. */
export function canonicalFilePath(u: URL): string {
  const q = new URLSearchParams([...u.searchParams].filter(([k]) => !['st', 'sid', 'began', 'exp', 'sig', 'fn'].includes(k)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))).toString();
  return `${u.pathname}${q ? `?${q}` : ''}`;
}
/** A file name the phone can keep: letters, digits, dot, dash and underscore only, with the given extension. */
export function fileName(base: string, ext: string): string {
  const b = base.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 80);
  return `${b || 'file'}.${ext}`;
}
