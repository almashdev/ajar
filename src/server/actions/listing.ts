'use server';
import { api, said } from '@/lib/db/repo';
import { REVIEW_WORDS } from '@/lib/format';
import { currentAccount, withinLimit } from '@/server/account';
import { boot, setting } from '@/server/site';
import { sendEmail } from '@/server/mail';
import { storage } from '@/integrations/storage';
import { CAR_AGREE, type CarState } from '@/features/cars/pick';
import { carChannelOn } from '@/server/cars';
import type { Result } from '@/features/forms/Form';
import { listingRows, titleFromFile } from '@/lib/csv';

// The lister's own listing: autosave, photos, publish, pause.
const FIELDS = ['title', 'category_id', 'place_id', 'condition', 'description', 'included', 'rules', 'price_day', 'price_week', 'price_month', 'min_days', 'available_from', 'pickup_address', 'pickup_postal'] as const;
export interface Mine { included?: string; questions?: Array<{ id: string; body: string; answer: string | null; status: 'open' | 'answered'; at: string }>; is_car?: boolean; car?: { status: CarState; agreed_at: string; can_undo: boolean } | null; handoff_on?: boolean; ship_profile_id?: string | null; weight_kg?: number | null; delivery_km?: number | null; delivery_base_cents?: number | null; delivery_km_cents?: number | null; has_pickup_point?: boolean; pay_at_pickup?: boolean; sale_on?: boolean; sale_mode?: string; sale_price_cents?: number | null; sale_was_cents?: number | null; sale_qty?: number; clearance?: boolean; currency?: string; currencies?: string[]; id: string; status: string; review_reason: string | null; slug: string | null; missing: string[]; updated_at: string; photos: Array<{ id: string; key: string; alt: string; sort: number }>; [k: string]: unknown }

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
    const r = await api<{ status: string; missing: string[]; reason?: string; word?: string; slug?: string; staff: string[]; title: string }>('listing_submit', { account_id: a.id, id });
    if (r.reason === 'forbidden') return { ok: false, status: 'forbidden', message: `The title says "${r.word}". ${REVIEW_WORDS.forbidden}` };
    if (r.missing.length) return { ok: false, missing: r.missing, status: r.status };
    if (r.reason === 'car') return { ok: false, status: 'car', message: REVIEW_WORDS.car };
    if (r.status === 'published') { await sendEmail('listing_published', a.email, { title: r.title, slug: r.slug }); return { ok: true, go: `/listing/${r.slug}?new=1`, status: r.status }; }
    await sendEmail('listing_in_review', a.email, { title: r.title, id, reason_words: REVIEW_WORDS[r.reason ?? ''] });
    await sendEmail('staff_listing_ready_for_review', r.staff, { title: r.title, reason: (r.reason ?? 'review').replace(/_/g, ' ') });
    return { ok: true, status: r.status, message: REVIEW_WORDS[r.reason ?? ''] ?? 'Your listing is in review.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
/** The member agrees that this car goes to CarmaCars.ca with their contact details, or takes that back before it was sent. */
export async function sendCar(fd: FormData): Promise<Result & { listing?: Mine }> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  const on = fd.get('do') !== 'undo';
  if (on && !carChannelOn()) return { ok: false, message: 'Add this car on CarmaCars.ca yourself for now.' };
  try { return { ok: true, message: on ? 'Thank you. Your car goes to CarmaCars.ca in a few minutes.' : 'Taken back. Nothing was sent.', listing: await api<Mine>('car_agree', { account_id: a.id, id: String(fd.get('id')), on, text: CAR_AGREE }) }; } catch (e) { return { ok: false, message: said(e) }; }
}
export async function updatePhoto(id: string, alt: string): Promise<{ ok: boolean; message?: string }> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try { await api('photo_update', { account_id: a.id, id, alt }); return { ok: true }; } catch (e) { return { ok: false, message: said(e) }; }
}
/** The cover is the photo with the lowest order: this one goes before every other. */
export async function coverPhoto(id: string, before: number): Promise<{ ok: boolean; message?: string }> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try { await api('photo_update', { account_id: a.id, id, sort: Math.trunc(before) - 1 }); return { ok: true }; } catch (e) { return { ok: false, message: said(e) }; }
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

/** The rental settings of a listing: units and the low-units alert, instant book, renting by the hour, the lister's own terms. */
export async function saveRentalSettings(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  const open_hours: Record<string, [number, number]> = {};
  const mins = (v: FormDataEntryValue | null) => { const m = /^(\d{2}):(\d{2})$/.exec(String(v ?? '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  for (let d = 0; d < 7; d++) { const o = mins(fd.get(`open_${d}`)), c = mins(fd.get(`close_${d}`)); if (fd.get(`day_${d}`) === 'on' && o !== null && c !== null) open_hours[String(d)] = [o, c]; }
  const fields = { units: String(fd.get('units') ?? '1'), low_units_alert: String(fd.get('low_units_alert') ?? ''), instant_book: fd.get('instant_book') === 'on', rent_mode: String(fd.get('rent_mode') ?? 'daily'),
    price_hour: String(fd.get('price_hour') ?? ''), slot_minutes: String(fd.get('slot_minutes') ?? '60'), open_hours, terms: String(fd.get('terms') ?? '').slice(0, 4000), turnaround_days: String(fd.get('turnaround_days') ?? '0') };
  try { await api('listing_rental_set', { account_id: a.id, id: String(fd.get('id')), fields }); return { ok: true, message: 'Saved.' }; } catch (e) { return { ok: false, message: said(e) }; }
}
/** The lister's calendar: block days for a listing, close days for one listing or for everything they list. */
export async function calendarSet(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  const what = String(fd.get('what'));
  try {
    if (what === 'block') { const r = await api<{ low_units: Record<string, unknown> | null }>('block_set', { account_id: a.id, listing_id: String(fd.get('listing_id')), start: String(fd.get('start') ?? ''), end: String(fd.get('end') ?? ''), units: String(fd.get('units') ?? '1'), note: String(fd.get('note') ?? '') });
      if (r.low_units) await sendEmail('lister_low_units', String(r.low_units.email), r.low_units); }
    else if (what === 'unblock') await api('block_set', { account_id: a.id, id: String(fd.get('id')), remove: true });
    else if (what === 'close') await api('closed_day_set', { account_id: a.id, listing_id: String(fd.get('listing_id') ?? '') || null, kind: String(fd.get('kind')), start: String(fd.get('start') ?? ''), end: String(fd.get('end') ?? ''), weekday: String(fd.get('weekday') ?? ''), note: String(fd.get('note') ?? '') });
    else if (what === 'open') await api('closed_day_set', { account_id: a.id, id: String(fd.get('id')), remove: true });
    else return { ok: false, message: 'That action is not available.' };
    return { ok: true, message: 'Saved.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
/** The category's own details on a listing (YP-12): the values are checked against each attribute's kind in the database. */
export async function saveAttributes(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  const values: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (k.startsWith('attr_') && typeof v === 'string') values[k.slice(5)] = v.slice(0, 120);
  try { await api('attributes_save', { account_id: a.id, id: String(fd.get('id')), values }); return { ok: true, message: 'Saved.' }; } catch (e) { return { ok: false, message: said(e) }; }
}
/** Remove a file from a listing (YP-11); the stored file goes with it. */
export async function removeFile(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try {
    const r = await api<{ key: string }>('attachment_remove', { account_id: a.id, id: String(fd.get('id')) });
    await storage().delete(r.key).catch(() => null);
    return { ok: true, go: `/account/listings/${String(fd.get('listing_id'))}?files=1` };
  } catch (e) { return { ok: false, message: said(e) }; }
}
/** The lister's shop page (YP-05). */
export async function saveShop(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try {
    const r = await api<{ handle: string }>('shop_save', { account_id: a.id, handle: String(fd.get('handle') ?? ''), name: String(fd.get('name') ?? ''), bio: String(fd.get('bio') ?? '').slice(0, 1500), place_id: String(fd.get('place_id') ?? '') });
    return { ok: true, message: `Saved. Your shop is at ajar.rent/shop/${r.handle}.`, go: '/account/shop' };
  } catch (e) { return { ok: false, message: said(e) }; }
}

/** A copy of my listing as a new draft: the facts in the database, then its photos (each copy owns its own files). */
export async function duplicateListing(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  if (!(await withinLimit('listing-duplicate', 30, '1 hour', a.id))) return { ok: false, message: 'That is a lot of copies. Wait a while and try again.' };
  try {
    const d = await api<{ id: string; photos: Array<{ key: string; alt: string }> }>('listing_duplicate', { account_id: a.id, id: String(fd.get('id') ?? '') });
    let lost = 0;
    for (const p of d.photos) {
      const f = await storage().get(p.key).catch(() => null);
      if (!f) { lost++; continue; }
      const key = `listing/${d.id.replace(/-/g, '')}/${crypto.randomUUID().replace(/-/g, '')}.${p.key.split('.').pop()}`;
      try {
        await storage().put(key, f.body, f.contentType);
        const n = await api<{ id: string }>('photo_add', { account_id: a.id, listing_id: d.id, key, content_type: f.contentType, bytes: f.body.length });
        if (p.alt) await api('photo_update', { account_id: a.id, id: n.id, alt: p.alt });
      } catch { lost++; await storage().delete(key).catch(() => null); }
    }
    return { ok: true, go: `/account/listings/${d.id}${lost ? '?photos=missing' : ''}` };
  } catch (e) { return { ok: false, message: said(e) }; }
}
export interface ImportResult { ok: boolean; message?: string; added?: number; unknown?: string[]; rows?: Array<{ row: number; ok: boolean; id?: string; title: string; error?: string }> }
/** Many drafts from a spreadsheet (a CSV file or pasted cells). A bad line says why and never stops the others. */
export async function importListings(text: string): Promise<ImportResult> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  if (!(await withinLimit('listing-import', 20, '1 hour', a.id))) return { ok: false, message: 'Too many tries. Wait a while.' };
  const p = listingRows(String(text).slice(0, 400_000), setting(await boot(), 'listing_import_max', 100));
  if (p.error) return { ok: false, message: p.error };
  try { return { ok: true, unknown: p.unknown, ...(await api<{ added: number; rows: ImportResult['rows'] }>('listings_import', { account_id: a.id, rows: p.rows })) }; } catch (e) { return { ok: false, message: said(e) }; }
}
/** One draft for one photo of a set; the browser then uploads the photo to it. `stop` says no other one can be added. */
export async function startFromPhoto(name: string): Promise<{ ok: boolean; id?: string; title?: string; message?: string; stop?: boolean }> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.', stop: true };
  if (!(await withinLimit('listing-photo-set', 200, '1 hour', a.id))) return { ok: false, message: 'That is a lot of items. Wait a while.', stop: true };
  try {
    const r = await api<{ rows: Array<{ ok: boolean; id?: string; title: string; error?: string }> }>('listings_import', { account_id: a.id, rows: [{ title: titleFromFile(String(name).slice(0, 200)) || 'New item' }] });
    const x = r.rows[0]!;
    return x.ok ? { ok: true, id: x.id, title: x.title } : { ok: false, message: x.error, stop: /plan holds/.test(x.error ?? '') };
  } catch (e) { return { ok: false, message: said(e), stop: true }; }
}
export interface Suggested { day_cents: number | null; week_cents: number | null; month_cents: number | null; near: { count: number; day_cents: number } | null }
export async function suggestPrice(id: string, value: string): Promise<{ ok: boolean; message?: string; price?: Suggested }> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try { return { ok: true, price: await api<Suggested>('price_suggest', { account_id: a.id, id, value: String(value).slice(0, 12) }) }; } catch (e) { return { ok: false, message: said(e) }; }
}
