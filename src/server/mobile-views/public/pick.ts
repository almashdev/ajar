import type { ViewDoc } from '@almash/kit/native-app/view';
import { kindLine } from '@almash/kit/by-category';
import { comingWeekend } from '@/features/shops/match';
import { NONE, PICK, PICK_H1, PICK_LEAD, readPick } from '@/features/pick/words';
import { todayIso, torontoTime } from '@/lib/dates';
import { whereNow } from '@/server/feed';
import { kindTiles, pickFor, pickKinds } from '@/server/pick';
import { readShops } from '@/server/shops';
import { boot } from '@/server/site';
import { done, gone, view, type Ctx } from '../registry';
import { townOptions } from './shops';

// Rent by kind in the phone app (REQ-053): the kinds, then the town and the days, then the item we picked.
const here = async (c: Ctx, place?: string) => { const [b, sr] = await Promise.all([boot(), readShops()]); return { b, sr, where: await whereNow(sr, b, place || (c.member?.place_id ?? undefined)) }; };
view({
  route: PICK, auth: 'public',
  get: async (c): Promise<ViewDoc> => {
    const { b, sr, where } = await here(c), code = c.query.get('kind');
    if (!code) return { title: PICK_H1, path: PICK, blocks: [{ t: 'quiet', text: PICK_LEAD }, { t: 'list', items: (await kindTiles(where)).map((k) => ({ id: k.code, title: k.label, detail: [k.open ? k.line : '', kindLine(k)].filter(Boolean).join('. '), ...(k.open ? { to: k.href } : {}) })) }] };
    const k = (await pickKinds(where)).find((x) => x.code === code), days = comingWeekend(todayIso(), torontoTime());
    if (!k) return gone();
    return { title: k.label, blocks: [{ t: 'quiet', text: PICK_LEAD }, { t: 'form', id: 'pick', submit: { act: 'pick', label: 'Show me the pick', params: { kind: k.code } }, fields: [
      { id: 'place', kind: 'select', label: 'Near', value: where.place ?? 'toronto', options: townOptions(sr, b.places) },
      { id: 'start', kind: 'date', label: 'First day', required: true, value: days[0] }, { id: 'end', kind: 'date', label: 'Last day', required: true, value: days[1] }] }, { t: 'button', label: 'Pick another kind', kind: 'quiet', to: PICK }] };
  },
  acts: { pick: async (c) => {
    const v = Object.fromEntries(Object.entries(c.body).map(([k, x]) => [k, String(x ?? '')])), a = readPick(v), { where } = await here(c, v.place);
    if (!a.kind || !a.start || (v.end && v.end < v.start!)) return done({ ok: false, message: 'Choose a first day from today on, and a last day that is not before it.' });
    const to = await pickFor(where, a);
    // the dates are in the form already; the times, the delivery and how many are still asked
    return to ? { to: to.startsWith('/request/') ? `${to}&edit=1` : to } : done({ ok: false, message: NONE });
  } }
});
