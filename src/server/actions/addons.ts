'use server';
import { api, said } from '@/lib/db/repo';
import { currentAccount } from '@/server/account';
import type { Result } from '@/features/forms/Form';

// Add-ons on a listing (row 18, YP-08) and the lister's own rental terms for every item (row 24). The database checks
// the prices and the wording; renters see the add-ons on the rent form and sign the terms with the agreement.
const f = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim().slice(0, 200);

export async function addonSave(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  const del = f(fd, 'action') === 'delete';
  try {
    await api('listing_addon_save', { account_id: a.id, id: f(fd, 'id'), addon_id: f(fd, 'addon_id') || null, action: del ? 'delete' : null, name: f(fd, 'name'), note: f(fd, 'note'),
      rental: f(fd, 'rental'), hour: f(fd, 'hour'), day: f(fd, 'day'), week: f(fd, 'week'), month: f(fd, 'month'), max_qty: f(fd, 'max_qty') || '1', required: fd.get('required') === 'on', active: del || !fd.has('active') || fd.getAll('active').includes('on') });
    return { ok: true, message: del ? 'Removed.' : 'Saved. Renters see it on the rent form.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}

export async function listerTermsSave(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try { await api('lister_terms', { account_id: a.id, terms: String(fd.get('terms') ?? '').slice(0, 4000) }); return { ok: true, message: 'Saved. Renters sign them with every new rental of your items.' }; }
  catch (e) { return { ok: false, message: said(e) }; }
}
