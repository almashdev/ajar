'use server';
import { api, said } from '@/lib/db/repo';
import { currentAccount } from '@/server/account';
import { sendAll } from '@/server/mail';
import type { Result } from '@/features/forms/Form';
import { cookies } from 'next/headers';

// Member money choices (YP-32 cash at pickup, YP-33 wallet). The database checks each one; these pass the form on and
// send the notices it hands back. Acting as a member never changes money settings.
type Notices = { notices?: Array<{ code: string; to: string[]; data: Record<string, unknown> }> };
const READ_ONLY = 'Payments, payouts and passwords are read-only while you act as a member.';
async function run(name: string, p: Record<string, unknown>, ok: string): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  if (a.acting) return { ok: false, message: READ_ONLY };
  try {
    const r = await api<Notices>(name, { ...p, account_id: a.id });
    await sendAll(r?.notices);
    return { ok: true, message: ok };
  } catch (e) { return { ok: false, message: said(e) }; }
}
export async function cashReceived(fd: FormData): Promise<Result> {
  return run('cash_received', { id: String(fd.get('id') ?? '') }, 'Saved. The renter has their receipt.');
}
export async function walletPref(fd: FormData): Promise<Result> {
  return run('wallet_pref', { refund_to: String(fd.get('refund_to') ?? '') }, 'Saved. Refunds from now on follow this choice.');
}
export async function listingPayOptions(fd: FormData): Promise<Result> {
  const on = fd.get('pay_at_pickup') === 'on';
  return run('listing_pay_options', { id: String(fd.get('id') ?? ''), pay_at_pickup: on }, on ? 'Saved. Renters can choose to pay you in cash at pickup.' : 'Saved. Renters pay online.');
}
/** The lister's currency (YP-35), for all their listings. */
export async function listerCurrency(fd: FormData): Promise<Result> {
  return run('lister_currency', { currency: String(fd.get('currency') ?? '') }, 'Saved. Your prices are now in this currency.');
}
/** The currency a visitor sees "about" prices in, kept in a cookie for a year (no account needed). */
export async function showCurrency(fd: FormData): Promise<Result> {
  const cur = String(fd.get('currency') ?? '').toUpperCase();
  const back = String(fd.get('back') ?? '/');
  if (!/^[A-Z]{3}$/.test(cur)) return { ok: false, message: 'Choose a currency from the list.' };
  (await cookies()).set('ajar_show_currency', cur, { path: '/', maxAge: 31_536_000, sameSite: 'lax', httpOnly: true, secure: process.env.NODE_ENV === 'production' });
  return { ok: true, go: back.startsWith('/') && !back.startsWith('//') ? back : '/' };
}
