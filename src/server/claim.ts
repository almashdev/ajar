import 'server-only';
import { cookies } from 'next/headers';
import { after } from 'next/server';
import { checkUpload, RULES } from '@almash/kit/src/security/upload.ts';
import { claimWords, type ClaimMail, type ClaimState, type ClaimView } from '@almash/kit/claim';
import { api } from '@/lib/db/repo';
import { appUrl } from '@/lib/env';
import { storage } from '@/integrations/storage';
import { sendEmail } from '@/server/mail';

// A business takes over its page (kit claim, REQ-112). The database decides who may (0185). The steps have their own secret in a
// cookie that scripts cannot read: it opens the steps and nothing else, no account is signed in before the last one.
const secure = () => appUrl().startsWith('https://');
const COOKIE = () => (secure() ? '__Host-ajar_claim' : 'ajar_claim');
/** Hours the steps stay open on the website; the email always opens them again. */
export const STEP_HOURS = 336;
const CODE = { link: 'shop_claim_link', remind: 'shop_claim_reminder', refused: 'shop_claim_refused', told: 'shop_claim_told' } as const;

export const claimView = (token: string) => (token && token.length <= 200 ? api<ClaimView | null>('shop_claim_view', { token }) : Promise.resolve(null));
export const claimSteps = (session: string | null | undefined) => (session && session.length === 64 ? api<ClaimState | null>('shop_claim_steps', { session }) : Promise.resolve(null));
export const claimCookie = async () => (await cookies()).get(COOKIE())?.value ?? null;
export async function setClaimCookie(session: string | null): Promise<void> {
  const jar = await cookies();
  if (session) jar.set(COOKIE(), session, { httpOnly: true, secure: secure(), sameSite: 'lax', path: '/', maxAge: STEP_HOURS * 3600 }); else jar.delete(COOKIE());
}
export async function sendClaimMail(m: ClaimMail | null | undefined): Promise<void> { if (m) await sendEmail(CODE[m.mail], m.email, { ...m }); }
/** After the answer is out, so the time it takes says nothing about whether an email went. */
export const mailLater = (m: ClaimMail | null | undefined) => { if (m) after(() => sendClaimMail(m)); };

/** A document that shows whose business it is. The key is asked first: without a claim of its own nothing is stored. */
export async function saveClaimDoc(key: string, bytes: Uint8Array): Promise<{ ok: boolean; message?: string }> {
  const no = (message: string) => ({ ok: false, message });
  if (!/^[0-9a-f]{64}$/.test(key)) return no('That did not work. Start again from the page of the business.');
  if (bytes.length > RULES.document.maxBytes) return no('That file is over 10 MB.');
  const check = checkUpload(bytes, { kind: 'image_or_pdf', maxBytes: RULES.document.maxBytes });
  if (!check.ok) return no('Send a PDF, JPEG or PNG.');
  // the same answer whether the key belongs to a claim or not
  const thanks = { ok: true, message: 'Thank you. We look at it and answer by email.' };
  if (!(await api<{ ok: boolean }>('shop_claim_key', { key })).ok) return thanks;
  const file = `claim/${crypto.randomUUID().replace(/-/g, '')}.${check.ext}`;
  await storage().put(file, bytes, check.contentType);
  const r = await api<{ ok: boolean; drop?: string | null; full?: boolean }>('shop_claim_doc', { key, doc: { key: file, type: check.contentType, bytes: bytes.length } }).catch(() => ({ ok: false, drop: null }) as { ok: boolean; drop?: string | null; full?: boolean });
  const old = r.ok ? r.drop : file;
  if (old) await storage().delete(old).catch(() => null);
  return r.full ? no(claimWords('Ajar').docFull) : thanks;
}

/** The job: reminders of unfinished claims, and documents past their 30 days. */
export async function claimsDue(): Promise<unknown> {
  const d = await api<{ mails: ClaimMail[]; docs: string[] }>('shop_claim_due');
  for (const m of d.mails) await sendClaimMail(m);
  for (const k of d.docs) await storage().delete(k).catch(() => null);
  return { reminders: d.mails.length, docs: d.docs.length };
}
