import 'server-only';
import { linkTokenHash } from '@almash/kit/src/payments/paylink.ts';
import { prepareContent, type Block } from '@almash/kit/src/esign/content.ts';
import { esign } from '@/integrations/esign';
import { api } from '@/lib/db/repo';

export interface RentalTerms { signed: boolean; terms: { blocks: Block[]; sha: string; signer: string } | null }
/** The rental terms of an open payment link, filled in for this rental, or that they are signed (website and app). */
export async function rentalTerms(token: string): Promise<RentalTerms> {
  const token_sha256 = await linkTokenHash(token);
  const ready = await api<{ signed: boolean } | null>('pay_ready', { token_sha256 });
  if (ready?.signed) return { signed: true, terms: null };
  const t = await api<{ fields: Record<string, string>; signer_name: string }>('terms_begin', { token_sha256 }).catch(() => null);
  const ag = t ? await (await esign()).rpc<{ title: string; version: number; body: string } | null>('agreement_current', { p_kind: 'rental_terms' }) : null;
  if (!t || !ag) return { signed: false, terms: null };
  const c = await prepareContent(ag, t.fields);
  return { signed: false, terms: { blocks: c.blocks, sha: c.contentSha256, signer: t.signer_name } };
}
