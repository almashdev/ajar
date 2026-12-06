'use server';
import { requestHubCall } from '@almash/kit/src/comms/hub-call.ts';
import { said } from '@/lib/db/repo';
import { env } from '@/lib/env';
import { asStaff, requireStaff } from '@/server/staff';
import type { Result } from '@/features/forms/Form';

// Call on the shared line (kit 0.1.4, ported from the reference platform's release 44 browser calls): the call is placed
// in the hub portal's browser phone with the shared number, never the staff member's own. The number is read here by id
// for the person asking (Sales only reach their own leads); the hub answers with a one-time page for that person.
export async function callOnSharedLine(fd: FormData): Promise<Result> {
  const s = await requireStaff();
  const kind = String(fd.get('kind') ?? ''), id = String(fd.get('id') ?? ''), side = String(fd.get('side') ?? '');
  if (!['lead', 'account', 'request'].includes(kind) || !/^[0-9a-f-]{36}$/.test(id)) return { ok: false, message: 'Nothing to call.' };
  let t: { phone: string; name: string | null; about: { kind: string; id: string } };
  try { t = await asStaff('staff_read', 'call_target', { kind, id, side }); } catch (e) { return { ok: false, message: said(e) }; }
  const base = env('HUB_INTERNAL_URL'), keyId = env('BIZ_TO_HUB_KEY_ID'), secret = env('BIZ_TO_HUB_KEY_SECRET');
  const r = await requestHubCall(base && keyId && secret ? { base, keyId, secret } : null, { to: t.phone, staffId: s.id, about: t.about, name: t.name });
  if (!r.ok) return { ok: false, message: r.message };
  return { ok: true, message: 'Opening the call in the hub.', go: r.url };
}
