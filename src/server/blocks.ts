import 'server-only';
import { api } from '@/lib/db/repo';

/** Where the other member stands: a rent request, a listing or a shop. */
export type BlockOn = { request_id: string } | { listing: string } | { handle: string };
/** The block this member set on that person, or null. */
export const blockOf = async (account: string, on: BlockOn): Promise<{ id: string } | null> =>
  (await api<Array<{ id: string }>>('member_blocks', { account_id: account, ...on }))[0] ?? null;
