import { takeMail } from '@almash/kit/mail-in';
import { repo } from '@/lib/db/repo';
import { env } from '@/lib/env';

// An email to one of our desks (REQ-142). Cloudflare hands each one to our mail worker, which signs it with MAIL_IN_SECRET and sends it here;
// anything unsigned is refused, and without the secret the door is shut. A customer's email becomes a lead (app.inbound_mail_take), which code,
// the website's AI, an agent and then a person answer. A failure answers 500, so the worker sends it again.
export const dynamic = 'force-dynamic';
const DESKS = ['hello', 'support', 'billing', 'privacy'].map((d) => `${d}@ajar.rent`);
const CUSTOMER = /\b(rent(al|als|ing|er)?|borrow|hire|lister|listing|deposit|pick[- ]?up|my (item|request)|AJ-?\d+)\b/i;
export const POST = (req: Request): Promise<Response> => takeMail(req, { secret: env('MAIL_IN_SECRET') ?? '', ours: DESKS, customer: CUSTOMER, file: (p) => repo().then((r) => r.rpc('inbound_mail_take', { p }, { schema: 'app', context: { job: 'mail_in' } })) });
