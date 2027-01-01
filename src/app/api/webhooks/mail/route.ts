import { takeMail } from '@almash/kit/mail-in';
import { repo } from '@/lib/db/repo';
import { env } from '@/lib/env';
import { boot, setting } from '@/server/site';

// An email to one of our desks (REQ-142). Cloudflare hands each one to our mail worker, which signs it with MAIL_IN_SECRET and sends it here;
// anything unsigned is refused, and without the secret the door is shut. The bank's note about an e-Transfer to our payment address (Settings:
// etransfer_email, which may be another address) goes to app.bank_receipt_take (0274). A customer's email becomes a lead (app.inbound_mail_take), which code,
// the website's AI, an agent and then a person answer. A failure answers 500, so the worker sends it again.
export const dynamic = 'force-dynamic';
const DESKS = ['hello', 'support', 'billing', 'privacy'].map((d) => `${d}@ajar.rent`);
const CUSTOMER = /\b(rent(al|als|ing|er)?|borrow|hire|lister|listing|deposit|pick[- ]?up|my (item|request)|AJ-?\d+)\b/i;
const file = async (fn: string, p: Record<string, unknown>) => (await repo()).rpc(fn, { p }, { schema: 'app', context: { job: 'mail_in' } });
export const POST = async (req: Request): Promise<Response> => {
  const pay = setting(await boot(), 'etransfer_email', '').trim().toLowerCase();
  const payTo = pay ? [pay] : [];
  return takeMail(req, { secret: env('MAIL_IN_SECRET') ?? '', ours: [...new Set([...DESKS, ...payTo])], customer: CUSTOMER, file: (p) => file('inbound_mail_take', p), payTo, receipt: (p) => file('bank_receipt_take', p) });
};
