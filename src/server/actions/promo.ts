'use server';
import { api, said } from '@/lib/db/repo';
import { currentAccount, withinLimit } from '@/server/account';
import type { Result } from '@/features/forms/Form';

// Promo codes on the rent form and My discounts (row 100): the database checks every rule and works out the amount.
export async function promoCheck(p: { slug: string; start: string; end: string; units: string; hours: string; code: string; addons?: Record<string, number> }): Promise<{ ok: boolean; cents?: number; label?: string; message?: string }> {
  if (typeof p?.code !== 'string' || typeof p.slug !== 'string') return { ok: false, message: 'That code could not be checked.' };
  if (!/^[A-Za-z0-9-]{4,24}$/.test(p.code.trim())) return { ok: false, message: 'Codes are 4 to 24 letters and numbers.' };
  if (!(await withinLimit('promo_check', 60, '1 hour'))) return { ok: false, message: 'Too many tries. Wait a while.' };
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to use a code.' };
  try {
    const r = await api<{ cents: number; label: string }>('promo_check', { slug: p.slug.slice(0, 120), start: p.start, end: p.end, units: p.units, hours: p.hours, code: p.code.trim(), account_id: a.id,
      addons: Object.fromEntries(Object.entries(p.addons ?? {}).filter(([k, v]) => /^[0-9a-f-]{36}$/.test(k) && Number.isInteger(v) && v > 0 && v <= 50).slice(0, 20).map(([k, v]) => [k, String(v)])) });
    return { ok: true, cents: r.cents, label: r.label };
  } catch (e) { return { ok: false, message: said(e) }; }
}
export async function redeemPoints(): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  if (a.acting) return { ok: false, message: 'Payments are read-only while you act as a member.' };
  try { await api('my_discounts', { account_id: a.id, action: 'redeem' }); return { ok: true, message: 'Done. The credit is in your wallet and is used on your next rental.' }; }
  catch (e) { return { ok: false, message: said(e) }; }
}
