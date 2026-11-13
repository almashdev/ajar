'use server';
import { api, said } from '@/lib/db/repo';
import { REVIEW_WORDS } from '@/lib/format';
import { currentAccount } from '@/server/account';
import { sendEmail } from '@/server/mail';
import { storage } from '@/integrations/storage';
import type { Result } from '@/features/forms/Form';

// The lister's own listing: autosave, photos, publish, pause.
const FIELDS = ['title', 'category_id', 'place_id', 'condition', 'description', 'rules', 'price_day', 'price_week', 'min_days', 'available_from', 'pickup_address', 'pickup_postal'] as const;
export interface Mine { id: string; status: string; review_reason: string | null; slug: string | null; missing: string[]; updated_at: string; photos: Array<{ id: string; key: string; alt: string; sort: number }>; [k: string]: unknown }

export async function saveListing(id: string, fields: Record<string, string>): Promise<{ ok: boolean; message?: string; listing?: Mine }> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  const clean = Object.fromEntries(Object.entries(fields).filter(([k]) => (FIELDS as readonly string[]).includes(k)).map(([k, v]) => [k, String(v).slice(0, 4000)]));
  try { return { ok: true, listing: await api<Mine>('listing_save', { account_id: a.id, id, fields: clean }) }; } catch (e) { return { ok: false, message: said(e) }; }
}
export async function publishListing(id: string): Promise<Result & { status?: string }> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try {
    const r = await api<{ status: string; missing: string[]; reason?: string; slug?: string; staff: string[]; title: string }>('listing_submit', { account_id: a.id, id });
    if (r.missing.length) return { ok: false, missing: r.missing, status: r.status };
    if (r.status === 'published') { await sendEmail('listing_published', a.email, { title: r.title, slug: r.slug }); return { ok: true, go: `/listing/${r.slug}?new=1`, status: r.status }; }
    await sendEmail('listing_in_review', a.email, { title: r.title, id, reason_words: REVIEW_WORDS[r.reason ?? ''] });
    await sendEmail('staff_listing_ready_for_review', r.staff, { title: r.title, reason: (r.reason ?? 'review').replace(/_/g, ' ') });
    return { ok: true, status: r.status, message: REVIEW_WORDS[r.reason ?? ''] ?? 'Your listing is in review.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
export async function updatePhoto(id: string, alt: string): Promise<{ ok: boolean; message?: string }> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try { await api('photo_update', { account_id: a.id, id, alt }); return { ok: true }; } catch (e) { return { ok: false, message: said(e) }; }
}
export async function removePhoto(id: string): Promise<{ ok: boolean; message?: string }> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try { const r = await api<{ key: string }>('photo_remove', { account_id: a.id, id }); await storage().delete(r.key).catch(() => null); return { ok: true }; } catch (e) { return { ok: false, message: said(e) }; }
}
export async function pauseListing(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  const what = String(fd.get('do'));
  try { await api('listing_pause', { account_id: a.id, id: String(fd.get('id')), on: what === 'pause', archive: what === 'archive' }); return { ok: true, go: '/account' }; } catch (e) { return { ok: false, message: said(e) }; }
}
