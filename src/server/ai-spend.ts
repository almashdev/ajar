import 'server-only';
import { spendGuard } from '@almash/kit/ai/spend';
import type { AiSpend } from '@almash/kit/ai';
import { repo } from '@/lib/db/repo';

// REQ-107: the kit's AI spend guard on this brand's database (migration 0109).
type Row = Parameters<AiSpend['record']>[0];
const call = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => (await repo()).rpc<T>(fn, args, { schema: 'app', context: { ai: fn } });
export const aiSpend: AiSpend = {
  stopped: spendGuard(() => call<{ stopped?: boolean }>('ai_spend', {})),
  record: (r: Row) => { void call('ai_served_add', { p: r }).catch(() => undefined); }
};
