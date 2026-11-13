'use server';
import { cleanLead, dedupeKey } from '@almash/kit/track/leads.ts';
import { verifyTurnstile } from '@almash/kit/security/turnstile.ts';
import { api, said } from '@/lib/db/repo';
import { env, isProd } from '@/lib/env';
import { visitorKey, withinLimit } from '@/server/account';
import { sendEmail } from '@/server/mail';
import type { Result } from '@/features/forms/Form';

// Lead forms (contact, lister interest). Honeypot, Turnstile and a rate limit; the same person on the same form the
// same day is one lead.
export async function sendLead(fd: FormData): Promise<Result> {
  if (String(fd.get('website') ?? '') !== '') return { ok: true, message: 'Thanks. We will reply soon.' };
  if (!(await verifyTurnstile({ secret: env('TURNSTILE_SECRET'), token: String(fd.get('cf-turnstile-response') ?? ''), allowMissingSecret: !isProd() }))) return { ok: false, message: 'Please confirm you are not a robot and try again.' };
  if (!(await withinLimit('lead', 10, '1 hour'))) return { ok: false, message: 'Too many messages from here. Wait a while and try again.' };
  const c = cleanLead({ name: fd.get('name'), email: fd.get('email'), phone: fd.get('phone'), message: fd.get('message'), source: 'website', form: String(fd.get('form') ?? 'contact'), brand: 'ajar' });
  if (!c.ok) return { ok: false, message: c.message };
  try {
    const r = await api<{ id: string; new: boolean; staff: string[] }>('lead_create', { ...c.lead, path: String(fd.get('path') ?? '').slice(0, 200), visitor: await visitorKey(), dedupe: dedupeKey({ ...c.lead, brand: 'ajar' }) });
    if (r.new) await sendEmail('staff_lead_new', r.staff, { id: r.id, form: c.lead.form });
    return { ok: true, message: 'Thanks. A person on our team will reply soon.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
