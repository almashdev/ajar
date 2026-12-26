'use server';
import { api, said } from '@/lib/db/repo';
import { currentAccount } from '@/server/account';
import { sendAll } from '@/server/mail';
import { storage } from '@/integrations/storage';
import type { Result } from '@/features/forms/Form';

// Catalog (YP-24), quote requests (YP-25) and price rules (YP-26), for members. The database holds every rule; these
// only pass the form on and send the notices it hands back.
type Notices = { notices?: Array<{ code: string; to: string[]; data: Record<string, unknown> }> };
const SIGN_IN: Result = { ok: false, message: 'Sign in to continue.' };
const field = (fd: FormData, k: string) => String(fd.get(k) ?? '').slice(0, 4000);
const fields = (fd: FormData, keys: string[]) => Object.fromEntries(keys.map((k) => [k, field(fd, k)]));

async function run(fd: FormData, name: string, keys: string[], ok: string | ((r: Record<string, unknown>) => Result)): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  try {
    const r = await api<Notices & Record<string, unknown>>(name, { ...fields(fd, keys), account_id: a.id });
    if (typeof r?.check === 'string') return { ok: false, message: r.check };
    await sendAll(r?.notices);
    return typeof ok === 'string' ? { ok: true, message: ok } : ok(r);
  } catch (e) { return { ok: false, message: said(e) }; }
}

export async function catalogRequest(fd: FormData): Promise<Result> {
  return run(fd, 'catalog_request', ['name', 'category_id', 'specs', 'price_low', 'price_high', 'note'], 'Sent. Our team answers by email, usually within two working days.');
}
/** A listing started from a catalog item: the stock photos are copied into the listing's own folder, so removing one
 *  from the catalog never touches a listing. */
export async function catalogUse(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  try {
    const r = await api<{ id: string; photos: Array<{ key: string; content_type: string }> }>('catalog_use', { account_id: a.id, item_id: field(fd, 'item_id') });
    for (const ph of r.photos) {
      const f = await storage().get(ph.key);
      if (!f) continue;
      const key = `listing/${r.id.replace(/-/g, '')}/${crypto.randomUUID().replace(/-/g, '')}.${ph.content_type === 'image/png' ? 'png' : 'jpg'}`;
      await storage().put(key, f.body, ph.content_type);
      await api('photo_add', { account_id: a.id, listing_id: r.id, key, content_type: ph.content_type, bytes: f.body.length }).catch(() => storage().delete(key));
    }
    return { ok: true, go: `/account/listings/${r.id}` };
  } catch (e) { return { ok: false, message: said(e) }; }
}

export async function rfqCreate(fd: FormData): Promise<Result> {
  return run(fd, 'rfq_create', ['category_id', 'place_id', 'title', 'details', 'quantity', 'start', 'end', 'delivery'], (r) => ({ ok: true,
    message: Number(r.listers) ? `Sent to ${Number(r.listers)} ${Number(r.listers) === 1 ? 'lister' : 'listers'}. Quotes arrive here and by email.` : 'Saved. No lister has a live item in that category yet; we email you when quotes arrive.' }));
}
export async function rfqReply(fd: FormData): Promise<Result> {
  return run(fd, 'rfq_reply', ['id', 'listing_id', 'price', 'note'], 'Your quote is sent. You can change it until the renter decides.');
}
export async function rfqAccept(fd: FormData): Promise<Result> {
  return run(fd, 'rfq_accept', ['id', 'reply_id'], (r) => ({ ok: true, go: `/account/requests/${String(r.request_id)}` }));
}
export async function rfqClose(fd: FormData): Promise<Result> {
  return run(fd, 'rfq_close', ['id'], 'Closed. The listers who answered are told.');
}

export async function priceRuleSave(fd: FormData): Promise<Result> {
  const weekdays = fd.getAll('weekdays').map(String).join(',');
  const f = new FormData();
  for (const [k, v] of fd.entries()) if (k !== 'weekdays') f.set(k, v);
  f.set('weekdays', weekdays);
  return run(f, 'price_rule_save', ['id', 'name', 'kind', 'start_date', 'end_date', 'weekdays', 'lead_min_days', 'lead_max_days', 'percent', 'listing_id', 'category_id', 'remove'],
    fd.get('remove') === 'true' ? 'Removed.' : 'Saved. Quotes use it from now on; rentals already sent keep their price.');
}
