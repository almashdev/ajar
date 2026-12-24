'use server';
import { api, said } from '@/lib/db/repo';
import { currentAccount, withinLimit } from '@/server/account';
import { sendAll } from '@/server/mail';
import type { Result } from '@/features/forms/Form';

// Delivery and shipping (YP-40): a lister's shipping profiles, a listing's delivery radius and profile, the fee
// preview on the rent form and the "it is on its way" step. The database checks and prices everything.
type Notices = { notices?: Array<{ code: string; to: string[]; data: Record<string, unknown> }> };
const f = (fd: FormData, k: string) => String(fd.get(k) ?? '').slice(0, 300);

export async function shipProfileSave(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  const table = [1, 2, 3, 4, 5].map((i) => ({ up_to_kg: f(fd, `w${i}`).trim(), price: f(fd, `p${i}`).trim() })).filter((r) => r.up_to_kg || r.price);
  try {
    await api('ship_profile_save', { account_id: a.id, id: f(fd, 'id') || null, action: f(fd, 'action') || null, name: f(fd, 'name'), kind: f(fd, 'kind') || 'flat', flat: f(fd, 'flat'),
      base: f(fd, 'base'), per_kg: f(fd, 'per_kg'), carrier: f(fd, 'carrier'), regions: f(fd, 'regions'), lead_days: f(fd, 'lead_days'), both_ways: fd.get('both_ways') === 'on', weight_table: table });
    return { ok: true, message: f(fd, 'action') === 'delete' ? 'Removed. Listings that used it are pickup or delivery only now.' : 'Saved. Put it on a listing from the listing page.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}

export async function listingHandoffSave(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try {
    await api('listing_handoff', { account_id: a.id, id: f(fd, 'id'), ship_profile_id: f(fd, 'ship_profile_id') || null, weight_kg: f(fd, 'weight_kg'),
      delivery_km: fd.get('delivers') === 'on' ? f(fd, 'delivery_km') : '', delivery_base: f(fd, 'delivery_base'), delivery_per_km: f(fd, 'delivery_per_km') });
    return { ok: true, message: 'Saved. Renters see the choices on the rent form.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}

export async function handoffQuote(slug: string, method: string, postal: string, units: number): Promise<{ ok: boolean; cents?: number; km?: number; currency?: string; message?: string }> {
  if (!(await withinLimit('handoff_quote', 240, '1 hour'))) return { ok: false, message: 'Too many tries. Wait a while.' };
  try {
    const r = await api<{ cents: number; km?: number; currency: string }>('handoff_quote', { slug, method, postal: String(postal).slice(0, 10), units });
    return { ok: true, cents: r.cents, km: r.km, currency: r.currency };
  } catch (e) { return { ok: false, message: said(e) }; }
}

export async function requestShip(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try {
    const r = await api<Notices>('request_ship', { account_id: a.id, id: f(fd, 'id'), tracking: f(fd, 'tracking') });
    await sendAll(r.notices);
    return { ok: true, message: 'Done. We told the renter it is on its way.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
