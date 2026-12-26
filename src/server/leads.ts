import 'server-only';
import { createLeadsRoute, leadOp, type LeadsDeps } from '@almash/kit/leads/server';
import type { GateRules } from '@almash/kit/leads';
import { api } from '@/lib/db/repo';
import { LEAD_FORMS } from '@/features/leads/names';
import { currentAccount, visitorKey, withinLimit } from '@/server/account';
import { sendEmail } from '@/server/mail';
import { setting, type Boot } from '@/server/site';
import { currentStaff } from '@/server/staff';
import { storeHost } from '@/server/store';

// Unsent forms and the phone box (almash REQ-123): the kit's route and rules over Ajar's database. No account is opened for a
// typed address and nothing is kept on a store of a lister (its visitors are not Ajar's).
type Phone = { id: string; new: boolean; staff: string[] };
const deps: LeadsDeps = {
  rpc: async <T,>(name: Parameters<LeadsDeps['rpc']>[0], p: Record<string, unknown>) => {
    const r = await api<T>(name, p), l = r as Phone;
    if (name === 'lead_phone' && l.new) await sendEmail('staff_lead_new', l.staff, { id: l.id, what: p.kind === 'dates' ? 'a number left on the calendar' : 'a number left on the photos' });
    return r;
  },
  forms: LEAD_FORMS, publicPage: /^\/request\/[0-9a-f-]{36}$/, visitor: visitorKey, account: async () => (await currentAccount())?.id ?? null,
  staff: async () => !!(await storeHost()) || !!(await currentStaff().catch(() => null)),
  limit: (action, max, window) => withinLimit(action, max, window), allowHeadless: process.env.NODE_ENV !== 'production'
};
export const leadsRoute = createLeadsRoute(deps);
/** The same writes from the phone app (src/server/mobile-views/public/forms.ts). */
export const appLead = (body: Record<string, unknown>) => leadOp({ ...deps, staff: undefined }, body);
export const boxRules = (b: Boot): GateRules => ({ photos: setting(b, 'phone_box_photos', false), dates: setting(b, 'phone_box_dates', false), free: Number(setting<unknown>(b, 'phone_box_free', 4)) || 4, skip: setting(b, 'phone_box_skip', true) });
