import 'server-only';
import { aiChat } from '@almash/kit/ai';
import { runEtransferJudge, type JudgeItem } from '@almash/kit/payments/etransfer-judge';
import { repo } from '@/lib/db/repo';
import { env } from '@/lib/env';
import { aiSpend } from '@/server/ai-spend';
import { sendAll, type Notice } from '@/server/mail';

const call = async <T>(fn: string, args: Record<string, unknown> = {}): Promise<T> => (await repo()).rpc<T>(fn, args, { schema: 'app', context: { job: 'etransfers' } });

/** e-Transfers the code could not place (0273): the website's AI names what one pays and the database checks it. What is left becomes a To do for
 *  Finance. While the owner's switch is off nothing is recorded here. */
export async function matchEtransfers(): Promise<Record<string, number>> {
  const ai = await runEtransferJudge({
    due: () => call<JudgeItem[]>('bank_receipt_ai_due'),
    ask: (c) => aiChat(env, c, { timeoutMs: 30_000, purpose: 'etransfer', spend: aiSpend }),
    said: (p) => call<boolean>('bank_receipt_ai_said', { p })
  });
  const t = await call<{ recorded: number; asked: number }>('bank_receipt_tick');
  return { ai_asked: ai.asked, ai_recorded: ai.recorded, recorded: t.recorded, to_people: t.asked, mailed: await sendAll(await call<Notice[]>('bank_receipt_notices')) };
}
