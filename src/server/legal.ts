import 'server-only';
import { legalLine } from '@/emails/brand';
import { boot, setting } from '@/server/site';

let last = '';
/** Our mailing address from Admin settings (public setting invite_mail_address); empty until an Admin writes it. */
export async function mailAddress(): Promise<string> {
  last = await boot().then((b) => setting(b, 'invite_mail_address', '').trim(), () => last);
  return last;
}
/** The legal line where the caller cannot wait (the investor kit's options): the address as last read. */
export const legalNow = (): string => { void mailAddress(); return legalLine(last); };
/** Who runs Ajar, for the terms and the privacy policy. */
export const runBy = async (): Promise<string> => `Almash Corp, ${(await mailAddress()).replace(/\.$/, '') || 'Toronto, Ontario, Canada'}`;
