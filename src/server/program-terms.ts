import 'server-only';
import { prepareContent, type Block } from '@almash/kit/src/esign/content.ts';
import { esign } from '@/integrations/esign';
import { api } from '@/lib/db/repo';
import type { ProgramTerms } from '@/features/people/words';

export type TermsBegin = ProgramTerms & { subject: string; party_id: string; signer_name: string; signer_email: string; fields: Record<string, string> };
export const agreement = async () => (await esign()).rpc<{ title: string; version: number; body: string; published_at?: string } | null>('agreement_current', { p_kind: 'lister_terms' });
/** The program terms of this lister (0293): where they stand, and the text to sign while there is one. Website and app. */
export async function programTerms(accountId: string): Promise<{ terms: ProgramTerms; text: { blocks: Block[]; sha: string; signer: string } | null }> {
  const terms = await api<ProgramTerms>('program_terms', { account_id: accountId });
  if (!terms.asked) return { terms, text: null };
  const [t, a] = await Promise.all([api<TermsBegin>('program_terms_begin', { account_id: accountId }), agreement()]);
  if (!a) return { terms, text: null };
  const c = await prepareContent(a, t.fields);
  return { terms, text: { blocks: c.blocks, sha: c.contentSha256, signer: t.signer_name } };
}
