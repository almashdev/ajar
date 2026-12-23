'use server';
import { pageField } from '@almash/kit/track';
import { cleanLead, dedupeKey } from '@almash/kit/src/track/leads.ts';
import { verifyTurnstile } from '@almash/kit/src/security/turnstile.ts';
import { headers } from 'next/headers';
import { api, said } from '@/lib/db/repo';
import { env, isProd } from '@/lib/env';
import { visitorKey, withinLimit } from '@/server/account';
import { sendEmail } from '@/server/mail';
import { appCall } from '@/server/app-context';
import type { Result } from '@/features/forms/Form';

// Lead forms (contact, lister interest). Honeypot, Turnstile and a rate limit; the same person on the same form the
// same day is one lead.
export async function sendLead(fd: FormData): Promise<Result> {
  if (String(fd.get('website') ?? '') !== '') return { ok: true, message: 'Thanks. We will reply soon.' };
  // the robot check cannot run in the store app, which has its own tighter limits (src/server/mobile-views/public/forms.ts)
  if (!appCall() && !(await verifyTurnstile({ secret: env('TURNSTILE_SECRET'), token: String(fd.get('cf-turnstile-response') ?? ''), allowMissingSecret: !isProd() }))) return { ok: false, message: 'Please confirm you are not a robot and try again.' };
  if (!(await withinLimit('lead', 10, '1 hour'))) return { ok: false, message: 'Too many messages from here. Wait a while and try again.' };
  const c = cleanLead({ name: fd.get('name'), email: fd.get('email'), phone: fd.get('phone'), message: fd.get('message'), source: 'website', form: String(fd.get('form') ?? 'contact'), brand: 'ajar' });
  if (!c.ok) return { ok: false, message: c.message };
  // where the lead came from: the campaign tags and click ids on the page the form was sent from (the database keeps
  // the known keys only), so every lead names its source
  const origin: Record<string, string> = {};
  try {
    const ref = new URL((await headers()).get('referer') ?? '');
    for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid']) { const v = ref.searchParams.get(k); if (v) origin[k] = v.slice(0, 120); }
    origin.landing = pageField(ref.pathname, 120)!;
  } catch { /* no referrer: the lead is still taken */ }
  const tagged = Boolean(origin.utm_source || origin.gclid || origin.fbclid);
  try {
    const r = await api<{ id: string; new: boolean; staff: string[] }>('lead_create', { ...c.lead, ...(tagged ? { source: '' } : {}), origin, path: pageField(fd.get('path'), 200) ?? '', visitor: await visitorKey(), dedupe: dedupeKey({ ...c.lead, brand: 'ajar' }) });
    if (r.new) await sendEmail('staff_lead_new', r.staff, { id: r.id, form: c.lead.form });
    return { ok: true, message: 'Thanks. A person on our team will reply soon.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
