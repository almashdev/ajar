// Live chat, the server's side (from CarmaCars web/src/server/chat.ts and /api/chat). The business route calls
// `visitorAction(deps, body)` for the visitor widget and `staffAction(deps, by, body)` for the staff inbox; both map one
// JSON request onto the database functions of sql/chat.sql.tmpl (through the business's door) and the agent.
import { handoffFor } from './reply-path.ts';
import type { AgentResult, Turn } from './agent.ts';

type J = Record<string, unknown>;
export interface ChatDb {
  open(p: J): Promise<J>; poll(token: string, after: number): Promise<J>; typing(token: string): Promise<boolean>;
  visitorMessage(token: string, body: string): Promise<J>; aiReply(token: string, p: J): Promise<J>;
  handoff(token: string, reason: string, message?: string): Promise<J>; contact(token: string, p: J): Promise<J>; staffNote(token: string, note: string): Promise<J>;
}
export interface VisitorDeps {
  db: ChatDb;
  /** Runs the assistant for one message: facts, tools and model are the business's (BrandChat + localModel). */
  answer(st: { history: Turn[]; page?: string | null; item?: string | null; name?: string | null; email?: string | null; phone?: string | null }, text: string): Promise<AgentResult>;
  /** The business's greeting text for a page, or null. */
  greeting?(page: string | null): string | null;
}
const TOKEN = /^[0-9a-f]{64}$/;

/** One visitor request: action open | poll | typing | send | contact | person. Never throws: a failure is `{ok:false}`. */
export async function visitorAction(d: VisitorDeps, body: J): Promise<J> {
  const action = String(body.action ?? '');
  const token = typeof body.token === 'string' && TOKEN.test(body.token) ? body.token : '';
  try {
    if (action === 'open') return await d.db.open({ token, vid: body.vid, page: body.page, item: body.item, name: body.name, email: body.email, phone: body.phone, greeting: body.greet ? d.greeting?.(String(body.page ?? '') || null) ?? undefined : undefined });
    if (!token) return { ok: false, error: 'not_found' };
    if (action === 'poll') return await d.db.poll(token, Number(body.after) || 0);
    if (action === 'typing') return { ok: await d.db.typing(token) };
    if (action === 'contact') return await d.db.contact(token, { name: body.name, email: body.email, phone: body.phone });
    if (action === 'person') { await d.db.handoff(token, 'asked for a person'); return await d.db.poll(token, Number(body.after) || 0); }
    if (action === 'send') {
      const text = String(body.text ?? '').trim().slice(0, 2000);
      const st = await d.db.visitorMessage(token, text);
      if (!st.ok || !st.ai) return st;
      let result: AgentResult;
      try { result = await d.answer({ history: (st.history as Turn[]) ?? [], page: st.page as string | null, item: st.item as string | null, name: st.name as string | null, email: st.email as string | null, phone: st.phone as string | null }, text); }
      catch (e) {
        const msg = (e instanceof Error ? e.message : String(e)).slice(0, 300);
        await d.db.aiReply(token, { body: null, ok: false, error: `error: ${msg}` });
        await d.db.staffNote(token, `The assistant could not reply (${msg}). Please answer the visitor.`);
        await d.db.handoff(token, 'the assistant is not available');
        return await d.db.poll(token, Number(body.after) || 0);
      }
      if (result.reply) await d.db.aiReply(token, { body: result.reply, meta: result.meta, model: result.model, ok: true });
      else {
        const h = handoffFor(result);
        await d.db.aiReply(token, { body: null, model: result.model, ok: result.ok, error: result.error });
        if (h.note) await d.db.staffNote(token, h.note);
        await d.db.handoff(token, h.reason);
      }
      return await d.db.poll(token, Number(body.after) || 0);
    }
  } catch { return { ok: false, error: 'server' }; }
  return { ok: false, error: 'action' };
}

export interface StaffDb {
  inbox(by: string, p: J): Promise<J>; counts(by: string): Promise<J>; thread(by: string, p: J): Promise<J>; act(by: string, action: string, p: J): Promise<J>;
}
const ACTIONS = new Set(['reply', 'take', 'release', 'note', 'typing', 'close', 'reopen']);
/** One staff request (the route has already proved who `by` is): action inbox | counts | thread | reply | take | release | note | typing | close | reopen. */
export async function staffAction(db: StaffDb, by: string, body: J): Promise<J> {
  const action = String(body.action ?? '');
  try {
    if (action === 'inbox') return await db.inbox(by, { status: body.status, limit: body.limit });
    if (action === 'counts') return await db.counts(by);
    if (action === 'thread') return await db.thread(by, { id: body.id, after: body.after });
    if (ACTIONS.has(action)) return await db.act(by, action, { id: body.id, body: body.body });
  } catch (e) { return { ok: false, error: e instanceof Error ? e.message.slice(0, 200) : 'server' }; }
  return { ok: false, error: 'action' };
}
