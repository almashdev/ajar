import 'server-only';
import { api, Refusal } from '@/lib/db/repo';
import type { Account } from '@/server/account';
import { sendAll } from '@/server/mail';
import { storage } from '@/integrations/storage';
import type { LastReturn } from '@/features/handover/Results';

// The saves that need photos: a pickup or return check, a monthly check-in visit and an ID sent for checking. One reading of the form and one call
// for the button on the page and for the upload queue, which sends the form once its photos are in (0192). They throw: the
// database refuses each of them without its photos, whoever sends it.
type Notices = { notices: Array<{ code: string; to: string[]; data: Record<string, unknown> }> };
type Done = { ok: true; message?: string; go?: string };
const s = (fd: FormData, k: string) => String(fd.get(k) ?? '');

export async function saveCheck(a: Account, fd: FormData): Promise<Done> {
  const results: Record<string, { ok: boolean; note: string }> = {}, id = s(fd, 'id'), stage = s(fd, 'stage');
  for (const [k, v] of fd.entries()) { const m = /^ok_(\d+)$/.exec(k)?.[1]; if (m) results[m] = { ok: v === 'yes', note: s(fd, `note_${m}`) }; }
  await api('handover_save', { account_id: a.id, id, stage, results });
  if (s(fd, 'complete') !== 'true') return { ok: true, message: 'Saved.' };
  const r = await api<Notices & { findings: string[]; status: string }>('handover_complete', { account_id: a.id, id, stage });
  await sendAll(r.notices);
  return { ok: true, go: `/account/requests/${id}?check=${r.findings.length ? 'findings' : 'done'}` };
}
/** The lister's pickup check from the last return of the same item: the photos (each a copy of its own, with the day it was taken)
 *  and the answers. A second press adds only what is missing. */
export async function useLastReturn(a: Account, fd: FormData): Promise<Done> {
  const id = s(fd, 'id'), h = await api<{ mine: { photos: Array<{ key: string }>; results: Record<string, unknown> }; last: LastReturn | null }>('handover_get', { account_id: a.id, id, stage: 'pickup', unit: '' });
  if (!h.last) throw new Refusal('There is no finished return check of this item to start from. Take the photos now.', 'P0001');
  const have = new Set(h.mine.photos.map((p) => p.key));
  for (const p of h.last.photos) {
    const key = `handover/${id.replace(/-/g, '')}/last-${p.key.split('/').pop()}`;
    if (have.has(key)) continue;
    const f = await storage().get(p.key);
    if (!f) continue;
    await storage().put(key, f.body, p.content_type);
    await api('handover_photo_add', { account_id: a.id, id, stage: 'pickup', item: String(p.item), key, content_type: p.content_type, bytes: p.bytes, taken_at: p.taken_at });
  }
  if (!Object.keys(h.mine.results).length && Object.keys(h.last.results).length) await api('handover_save', { account_id: a.id, id, stage: 'pickup', results: h.last.results });
  return { ok: true, message: 'The last return is in your check. Look it over, then finish the check.', go: `/account/requests/${id}/check?stage=pickup` };
}
export async function finishVisit(a: Account, fd: FormData): Promise<Done> {
  await api('checkin_complete', { account_id: a.id, id: s(fd, 'id'), checklist: Object.fromEntries(fd.getAll('item').map(String).map((i) => [i, fd.get(`ok:${i}`) === 'yes'])),
    damage_found: fd.get('damage') === 'on', notes: s(fd, 'notes') });
  return { ok: true, message: 'Saved. Thank you: the renter and our team can see it on the rental.' };
}
export async function sendId(a: Account, fd: FormData): Promise<Done> {
  if (a.acting) throw new Refusal('ID checks are read-only while you act as a member.', 'P0001');
  await api('id_submit', { account_id: a.id, doc_kind: s(fd, 'doc_kind'), expires_on: s(fd, 'expires_on').slice(0, 10) });
  return { ok: true, message: 'Sent. We check IDs within a few hours and email you.' };
}
