import { agentRoute } from '@almash/kit/agents';
import { repo } from '@/lib/db/repo';
import { splitNotices } from '@/lib/agent-notices';
import { sendAll } from '@/server/mail';

// The agent runner's one address (REQ-050). An agent signs each call with its own key; the database checks everything
// (app.agent_op, 0149). A confirmed change sends the same emails as when a person does it.
export const dynamic = 'force-dynamic';
export const POST = agentRoute(async (hash, op, args) => {
  const raw = await (await repo()).rpc<Record<string, unknown>>('agent_op', { p_key_hash: hash, p_op: op, p_args: args }, { schema: 'app', context: { agent: op } });
  if (op !== 'call') return raw;
  const { out, send } = splitNotices(raw, args.confirm === true);
  await sendAll(send);
  return out;
}, {}, (mail) => sendAll(splitNotices({ ok: true, result: mail.answer }, true).send));
