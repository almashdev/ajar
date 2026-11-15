'use server';
import { api, said } from '@/lib/db/repo';
import { currentAccount } from '@/server/account';
import { startPurchase } from '@/server/actions/sponsored';
import type { Result } from '@/features/forms/Form';

// The lister's own store: open it on its subdomain, its look, its own domain; the monthly own-domain plan (first
// month by card, then renewed from the card on file; cancel puts the store back on its subdomain at the month's end).
export async function saveStore(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try {
    const r = await api<{ origin: string }>('store_save', { account_id: a.id, store_on: fd.get('store_on') === 'true', color: String(fd.get('color') ?? ''), tagline: String(fd.get('tagline') ?? ''), custom_domain: String(fd.get('custom_domain') ?? '') });
    return { ok: true, message: `Saved. Your store is at ${r.origin}.` };
  } catch (e) { return { ok: false, message: said(e) }; }
}
export async function startStorePlan(): Promise<Result> { return startPurchase({ kind: 'store_plan' }); }
export async function cancelPlan(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  if (a.acting) return { ok: false, message: 'Payments, payouts and passwords are read-only while you act as a member.' };
  try {
    const undo = fd.get('undo') === 'true';
    await api('plan_cancel', { account_id: a.id, product: String(fd.get('product') ?? ''), undo });
    return { ok: true, message: undo ? 'Your plan carries on.' : 'Cancelled. It works until the end of the month you paid for.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
