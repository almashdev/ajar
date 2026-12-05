// Live chat assistant (kit 0.4.0; from CarmaCars web/src/features/chat/agent.ts, made brand-neutral). One visitor
// message in, one reply (or a hand-over to a person) out. The model never computes a price: it calls the brand's
// tools (quote, search, availability, anything the brand registers), which read the database, and its reply may only
// repeat amounts those tools returned (guardrails.ts). Dependencies are passed in, so tests run it with a stub model.
import { centsIn, checkReply, escalationFor, ESCALATION_WORDS, tidy, type Escalation, type ReplyContext } from './guardrails.ts';

export interface Usage { inputTokens: number; outputTokens: number }
export interface Step {
  action: 'reply' | 'tool' | 'start_request' | 'handoff';
  reply?: string; tool?: string; args?: Record<string, unknown>;
  name?: string; email?: string; phone?: string; note?: string; reason?: string;
}
export type ModelCall = (system: string, prompt: string) => Promise<
  { ok: true; data: Step; usage: Usage; model: string } | { ok: false; reason: string; message: string; usage?: Usage }>;

export interface ChatTool {
  /** One line the model reads: what the tool does and the args it needs (names and formats). */
  description: string;
  /** Runs against the database. `note` is the line the model reads next; `values` carries amounts the reply may repeat. */
  run(args: Record<string, unknown>): Promise<{ ok: boolean; note: string; values?: unknown }>;
}
export interface Faq { topic: string; test: RegExp; reply: () => string }
export interface Turn { sender: 'visitor' | 'ai' | 'staff' | 'system'; body: string; meta?: Record<string, unknown> }

export interface BrandChat {
  brand: string;
  /** What the assistant is, one or two sentences ("the assistant in the live chat of x.ca, a ... business in ..."). */
  about: string;
  /** The facts block: settings, rules, offerings. Every amount here may be repeated by the assistant. */
  facts(focus: { text: string; page?: string | null; item?: string | null }): string;
  /** Amounts and percentages the facts state (rates, fees), on top of what tools return. */
  allowed(): { cents: Iterable<number>; percents: Iterable<number> };
  neverSay?: string[];
  blocked?: RegExp;
  faqs?: Faq[];
  tools: Record<string, ChatTool>;
  lead(args: Record<string, string | number | undefined>): Promise<{ ok: boolean; missing?: string; reference?: string }>;
  /** Extra escalation patterns for this business (a repair, a delivery gone wrong). */
  escalate?: Array<[Escalation, RegExp]>;
  /** Said after a lead is stored. */
  leadThanks?(name: string | undefined, reference: string): string;
}
export interface AgentInput { history: Turn[]; text: string; page?: string | null; item?: string | null; name?: string | null; email?: string | null; phone?: string | null }
export interface AgentResult {
  reply?: string; handoff?: { reason: string; escalation?: Escalation }; model?: string; ok: boolean; error?: string;
  usage: Usage;
  meta: { tools: Array<{ name: string; args: Record<string, unknown>; ok: boolean }>; refused?: string[]; cents?: number[]; faq?: string };
}

export const STEP_SCHEMA = {
  type: 'object',
  properties: {
    action: { type: 'string', enum: ['reply', 'tool', 'start_request', 'handoff'] },
    reply: { type: 'string' }, tool: { type: 'string' }, args: { type: 'object' },
    name: { type: 'string' }, email: { type: 'string' }, phone: { type: 'string' }, note: { type: 'string' }, reason: { type: 'string' }
  },
  required: ['action']
} as const;

export const CONTACT_ASK = 'In case we get cut off, what is the best phone number or email to reach you?';
const asksContact = (s: string) => /\b(phone|number|email|e-mail)\b/i.test(s);
/** A reply with the contact question added, when it is the first answer and nothing asks it already. */
export function withContactAsk(reply: string, input: Pick<AgentInput, 'email' | 'phone' | 'history'>): string {
  if (input.email || input.phone || asksContact(reply)) return reply;
  if (input.history.some((t) => t.sender === 'ai' && !(t.meta as { greeting?: boolean } | undefined)?.greeting)) return reply;
  return `${reply} ${CONTACT_ASK}`;
}

export function systemFor(b: BrandChat): string {
  const tools = Object.entries(b.tools).map(([n, t]) => `- ${n}: ${t.description}`).join('\n');
  return `You are ${b.about}
Answer in plain, friendly, short sentences (at most 4 sentences). Never use long dashes. Write the brand as ${b.brand}.
Use only the FACTS and the TOOL RESULTS. Never invent a price, a fee, a date, an item or a policy. Never compute a price yourself: call a tool, then copy the amounts exactly as the tool result gives them.
Never offer a discount, a promo code or a price change. Never promise that anything is held, booked or confirmed until the FACTS say it is. Never give legal advice.
Hand over to a person (action "handoff") for complaints, problems, payments, refunds, legal questions, anything you are not sure about, or when the visitor asks for a person.
To start a request for the visitor, collect their full name, email and phone and what they want, then use action "start_request".
TOOLS (action "tool", with "tool" and "args"):
${tools}
Answer with one JSON object: {"action": "reply" | "tool" | "start_request" | "handoff", "reply": "text for the visitor (for reply and handoff)", "tool": "name", "args": {...}, "name": "", "email": "", "phone": "", "note": "", "reason": ""}.`;
}

function transcript(history: Turn[]): string {
  return history.slice(-12).map((t) => `${t.sender === 'visitor' ? 'Visitor' : t.sender === 'staff' ? 'Staff' : 'Assistant'}: ${t.body.replace(/\s+/g, ' ').slice(0, 600)}`).join('\n');
}

export function replyContext(b: BrandChat, toolValues: unknown[], history: Turn[]): ReplyContext {
  const al = b.allowed();
  const cents = new Set<number>(al.cents);
  for (const v of toolValues) centsIn(v, cents);
  for (const t of history) if (t.meta && Array.isArray((t.meta as { cents?: unknown }).cents)) for (const n of (t.meta as { cents: number[] }).cents) cents.add(n);
  return { allowedCents: cents, allowedPercents: new Set<number>([...al.percents, 5, 100]), neverSay: b.neverSay ?? [], brand: b.brand, blocked: b.blocked };
}

/** A common question answered from the facts with no model call: a short message about exactly one topic. */
export function faqReply(b: BrandChat, text: string): { topic: string; reply: string } | null {
  const t = text.trim().toLowerCase();
  if (t.length > 160 || /\d{4}-\d{2}-\d{2}|\b(today|tomorrow|tonight|weekend|next week)\b/.test(t)) return null;
  const hits = (b.faqs ?? []).filter((f) => f.test.test(t));
  return hits.length === 1 ? { topic: hits[0]!.topic, reply: hits[0]!.reply() } : null;
}

export async function runAgent(b: BrandChat, model: ModelCall, input: AgentInput): Promise<AgentResult> {
  const usage: Usage = { inputTokens: 0, outputTokens: 0 };
  const meta: AgentResult['meta'] = { tools: [] };
  const why = escalationFor(input.text, b.escalate);
  if (why) return { ok: true, usage, handoff: { reason: ESCALATION_WORDS[why], escalation: why }, meta };

  const faq = faqReply(b, input.text);
  if (faq) {
    const c = checkReply(faq.reply, replyContext(b, [], input.history));
    if (c.ok) return { ok: true, usage, model: 'faq', reply: withContactAsk(c.text, input), meta: { ...meta, faq: faq.topic } };
  }
  const notes: string[] = [];
  const toolValues: unknown[] = [];
  let modelName: string | undefined;
  const known = [input.name && `name ${input.name}`, input.email && `email ${input.email}`, input.phone && `phone ${input.phone}`].filter(Boolean).join(', ');
  const last = input.history[input.history.length - 1];
  const history = last && last.sender === 'visitor' && last.body.trim() === input.text.trim() ? input.history : [...input.history, { sender: 'visitor' as const, body: input.text }];
  const recent = [input.text, ...input.history.slice(-6).map((t) => t.body)].join(' ');
  const base = `FACTS:\n${b.facts({ text: recent, page: input.page, item: input.item })}\n\nThe visitor is on: ${input.page ?? 'the site'}${input.item ? ` (${input.item})` : ''}.${known ? ` Known: ${known}.` : ''}\n\nCONVERSATION:\n${transcript(history)}`;
  const system = systemFor(b);

  for (let i = 0; i < 3; i++) {
    const r = await model(system, `${base}${notes.length ? `\n\nTOOL RESULTS:\n${notes.join('\n')}` : ''}\n\nNext step (one JSON object):`);
    usage.inputTokens += r.usage?.inputTokens ?? 0; usage.outputTokens += r.usage?.outputTokens ?? 0;
    if (!r.ok) return { ok: false, usage, model: modelName, error: `${r.reason}: ${r.message}`, handoff: { reason: 'the assistant is not available' }, meta };
    modelName = r.model;
    const s = r.data;
    if (s.action === 'handoff') return { ok: true, usage, model: modelName, handoff: { reason: (s.reason || 'the assistant handed over').slice(0, 200) }, meta };
    if (s.action === 'tool') {
      const tool = s.tool ? b.tools[s.tool] : undefined;
      if (!tool || !s.tool) { notes.push(`tool ${s.tool ?? ''}: no such tool. Use one from the list.`); meta.tools.push({ name: s.tool ?? '', args: {}, ok: false }); continue; }
      const out = await tool.run(s.args ?? {});
      meta.tools.push({ name: s.tool, args: s.args ?? {}, ok: out.ok });
      if (out.values !== undefined) toolValues.push(out.values);
      notes.push(`${s.tool}: ${out.note}`);
      continue;
    }
    if (s.action === 'start_request') {
      const res = await b.lead({ name: s.name ?? input.name ?? undefined, email: s.email ?? input.email ?? undefined, phone: s.phone ?? input.phone ?? undefined, note: s.note, item: input.item ?? undefined });
      meta.tools.push({ name: 'start_request', args: {}, ok: res.ok });
      if (!res.ok) { notes.push(`start_request: missing ${res.missing ?? 'details'}. Ask the visitor for it.`); continue; }
      const first = (s.name ?? input.name ?? '').split(' ')[0];
      return { ok: true, usage, model: modelName, meta, reply: tidy(b.leadThanks?.(first || undefined, res.reference ?? '') ?? `Thanks${first ? `, ${first}` : ''}. Your request is with our team (reference ${res.reference}). A team member will contact you.`, b.brand) };
    }
    const c = checkReply(s.reply ?? '', replyContext(b, toolValues, input.history));
    if (c.ok) {
      const cents = [...centsIn(toolValues)];
      return { ok: true, usage, model: modelName, reply: withContactAsk(c.text, input), meta: { ...meta, ...(cents.length ? { cents } : {}) } };
    }
    meta.refused = [...(meta.refused ?? []), c.reason];
    return { ok: true, usage, model: modelName, meta, handoff: { reason: `the assistant could not answer safely (${c.reason})` } };
  }
  return { ok: true, usage, model: modelName, meta, handoff: { reason: 'the assistant needed too many steps' } };
}
