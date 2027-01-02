import 'server-only';
import { after } from 'next/server';
import { createSignDocs } from '@almash/kit/sign-docs/server';
import { crossSiteWriteRefused } from '@almash/kit/src/security/request-guard.ts';
import { storage } from '@/integrations/storage';
import { api, door, Refusal } from '@/lib/db/repo';
import { appUrl, env } from '@/lib/env';
import { clientIp } from '@/lib/identity';
import { sendEmail } from '@/server/mail';

// The proxy refuses a write from another website first; this one stays for a route that is ever left out of it
export const crossSite = (req: Request): boolean => { const u = new URL(req.url); return crossSiteWriteRefused(req.method, `${u.protocol}//${req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? u.host}${u.pathname}`, req.headers.get('origin'), req.headers.get('sec-fetch-site'), []); };

// Documents to sign (kit sign-docs, REQ-112). The database decides who sees what; the kit moves the PDFs, makes the signed
// copy and answers the requests.
export const signDocs = createSignDocs<{ id: string }>({
  door: (staff, kind, name, p) => door(staff.id, kind, name, p),
  rpc: async <T,>(fn: string, args: Record<string, unknown>) =>
    (fn === 'rate_check' ? (await api<{ ok: boolean }>('rate', { key: args.p_key, max: args.p_max, window: args.p_window })).ok : await api(fn, args)) as T,
  store: () => storage(),
  mail: (m) => sendEmail(m.code, m.to, m.vars),
  isRefusal: (e) => e instanceof Refusal && ['P0001', '42501'].includes(e.code ?? ''),
  origin: () => appUrl(),
  crossSite,
  clientIp: (h) => { const ip = clientIp(h); return ip === 'unknown' ? null : ip; },
  salt: env('VISITOR_SALT') ?? env('SESSION_SECRET') ?? 'dev-salt',
  timeZone: 'America/Toronto',
  base: '/staff/documents',
  later: (work) => after(work)
});
