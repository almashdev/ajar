'use server';
import type { DoorCall } from '@almash/kit/db/door.ts';
import { releaseHold } from '@almash/kit/payments/flows.ts';
import { api, said } from '@/lib/db/repo';
import { payDb, payments } from '@/integrations/payments';
import { asStaff, currentStaff } from '@/server/staff';
import { sendEmail } from '@/server/mail';
import type { Result } from '@/features/forms/Form';

// Staff and Admin actions. Each one is a name on the door's allow-list; the database checks the role again.
const WRITES: Record<string, DoorCall> = {
  request_answer: 'ops_do', request_confirm: 'ops_do', listing_decide: 'ops_do', lister_decide: 'ops_do', account_suspend: 'ops_do', order_note: 'staff_do',
  lead_assign: 'staff_do', lead_status: 'staff_do', lead_note: 'staff_do', todo_close: 'staff_do', todo_snooze: 'staff_do', alert_read: 'staff_do',
  setting_set: 'admin_do', lister_field_set: 'admin_do', category_set: 'admin_do', owner_step_done: 'admin_do', prize_set: 'admin_do', game_kind_set: 'admin_do', gsc_disconnect: 'admin_do', listing_seo_set: 'staff_do', request_mark: 'ops_do', commission_set: 'staff_do', closed_day_set: 'admin_do', review_hide: 'staff_do', refund_begin: 'staff_do', deposit_release: 'staff_do', payout_hold: 'staff_do'
};
const BOOL = new Set(['approve', 'on', 'requires_approval', 'active', 'remove', 'hide', 'hold']);
export async function staffDo(fd: FormData): Promise<Result> {
  const s = await currentStaff();
  if (!s) return { ok: false, message: 'Your session ended. Sign in again from the hub.' };
  const name = String(fd.get('_do') ?? '');
  const call = WRITES[name];
  if (!call) return { ok: false, message: 'That action is not available.' };
  const p: Record<string, unknown> = {};
  for (const [k, v] of fd.entries()) {
    if (k.startsWith('_') || k.startsWith('$') || typeof v !== 'string') continue;
    p[k] = BOOL.has(k) ? v === 'true' || v === 'on' : v;
  }
  try {
    if (name === 'setting_set') { try { p.value = JSON.parse(String(fd.get('value_json') ?? p.value)); } catch { p.value = String(p.value ?? ''); } delete p.value_json; }
    if (name === 'todo_snooze') p.until = new Date(Date.now() + Number(p.days ?? 1) * 86_400_000).toISOString();
    if (name === 'category_set' && p.deposit !== undefined) { p.deposit_cents = Math.round(Number(p.deposit) * 100); delete p.deposit; }
    const r = await asStaff<Record<string, unknown>>(call, name, p);
    // money actions: the database decides who may and how much, then the payment provider is asked, then the ledger records its answer
    if (name === 'refund_begin') {
      const { adapter } = payments(); const db = await payDb();
      const f = await adapter.refund({ paymentIntentId: (r.intent_id as string | null) ?? null, chargeId: (r.charge_id as string | null) ?? null, amountCents: Number(r.amount_cents), idempotencyKey: String(r.key), metadata: { reference: String(r.reference), staff_id: s.id } });
      await db.rpc('refund_event', { p: { refund_id: f.id, status: f.status, amount: f.amountCents, intent_id: r.intent_id, charge_id: r.charge_id, failure_reason: f.failureReason } });
      return f.status === 'failed' ? { ok: false, message: f.failureReason ?? 'The refund failed at the payment provider.' } : { ok: true, message: 'Refunded. It reaches the card in 5 to 10 business days.' };
    }
    if (name === 'deposit_release') {
      await releaseHold(payments().adapter, await payDb(), String(r.intent_id));
      const d = await api<{ notice?: { code: string; to: string[]; data: Record<string, unknown> } }>('deposit_result', { id: r.id, released: true });
      if (d.notice) await sendEmail(d.notice.code, d.notice.to, d.notice.data);
      return { ok: true, message: 'The deposit hold was released.' };
    }
    // the emails that follow a staff decision, in the Ajar theme
    if (name === 'listing_decide') await sendEmail(r.status === 'published' ? 'listing_published' : 'listing_not_approved', String(r.email), r);
    if (name === 'lister_decide' && r.status === 'approved') await sendEmail('lister_approved', String(r.email), { first: String(r.name).split(' ')[0], published: r.published });
    if (name === 'request_confirm') await sendEmail('rent_request_confirmed', String(r.renter_email), r);
    if (name === 'request_answer') await sendEmail(r.status === 'accepted' ? 'rent_request_accepted' : r.status === 'declined' ? 'rent_request_declined' : 'renter_request_needs_info', String(r.renter_email), r);
    return { ok: true, message: String(fd.get('_done') ?? 'Done.') };
  } catch (e) { return { ok: false, message: said(e) }; }
}
