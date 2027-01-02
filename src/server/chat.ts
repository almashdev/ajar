import 'server-only';
import { codeThenAi, percentsIn, siteAnswer, type BrandChat, type StaffDb, type VisitorDeps } from '@almash/kit/chat';
import { cleanLead, dedupeKey } from '@almash/kit/src/track/leads.ts';
import { api, repo } from '@/lib/db/repo';
import { env } from '@/lib/env';
import { lastGood } from '@/lib/last-good';
import { visitorKey, withinLimit } from '@/server/account';
import { sendEmail } from '@/server/mail';
import { siteAi } from '@/server/site-ai';
import { faqItems } from '@/server/faq';
import { boot } from '@/server/site';
import { chatAsk } from '@/features/chat/ask';
import { ESCALATE, FAQS, HOLD } from '@/features/chat/topics';
import { placeOf, priceOf } from '@/features/feed/FeedCard';
import { allTowns } from '@/features/shops/match';
import { readFeed, whereNow } from '@/server/feed';
import { readShops } from '@/server/shops';

// Live chat on ajar.rent (kit chat, migration 0094). The assistant runs in plain code first (kit rulesAgent, REQ-086), then on the website's AI (site-ai.ts, REQ-142). It
// answers from the facts below and the site's FAQ, never states an item's price (each listing and the checkout show it), and hands over
// to a person for anything else. A chat that leaves contact details becomes a lead, the same way the contact form does.
type J = Record<string, unknown>;
const call = async <T,>(fn: string, args: Record<string, unknown>): Promise<T> => (await repo()).rpc<T>(fn, args, { schema: 'app', context: { chat: fn } });

export const chatDb = {
  open: (p: J) => call<J>('chat_open', { p }),
  poll: (token: string, after: number) => call<J>('chat_poll', { p_token: token, p_after: after }),
  typing: (token: string) => call<boolean>('chat_typing', { p_token: token }),
  visitorMessage: (token: string, body: string) => call<J>('chat_visitor_message', { p_token: token, p_body: body }),
  aiReply: (token: string, p: J) => call<J>('chat_ai_reply', { p_token: token, p }),
  handoff: (token: string, reason: string, message?: string) => call<J>('chat_handoff', { p_token: token, p_reason: reason, p_message: message ?? null }),
  contact: (token: string, p: J) => call<J>('chat_contact', { p_token: token, p }),
  staffNote: (token: string, note: string) => call<J>('chat_staff_note', { p_token: token, p_note: note }),
  taste: (token: string, p: J) => call<J>('chat_taste_set', { p_token: token, p })
};
export const staffDb: StaffDb = {
  inbox: (by, p) => call<J>('chat_inbox', { p_by: by, p }),
  counts: (by) => call<J>('chat_counts', { p_by: by }),
  thread: (by, p) => call<J>('chat_thread', { p_by: by, p }),
  act: (by, action, p) => call<J>('chat_staff_do', { p_by: by, p_action: action, p }),
  // the visitor has left the page: the answer goes to the email they gave, once per ten minutes (REQ-035)
  away: async (m) => { if (await withinLimit(m.once, 1, '1 hour', 'mail')) await sendEmail('customer_chat_reply', m.email, { name: m.name, message: m.body }); }
};

/** What our people tell customers, and an Admin let the website say (app.site_knowledge, REQ-162). Without it the assistant says what it always did. */
const siteKnowledge = () => lastGood('known', () => call<NonNullable<BrandChat['known']>>('site_knowledge', {}));

export async function ajarChat(): Promise<BrandChat> {
  const [b, faq, known] = await Promise.all([boot(), faqItems(), siteKnowledge().catch(() => [])]);
  const categories = b.categories.map((c) => c.name);
  return {
    brand: 'Ajar',
    about: 'the assistant in the live chat of ajar.rent, a marketplace where people rent items from each other: listers list items, renters send rent requests.',
    facts: () => [
      `Item categories: ${categories.join(', ') || 'listed on the Catalogue page (/catalogue)'}.`,
      'Never state the price or the deposit of an item. Each listing shows its price and deposit, and the checkout shows the total before anyone pays.',
      'How renting works: find an item, send a rent request (free), the lister answers, then the renter signs the rental terms and pays by card, picks the item up and returns it. The steps are on /how-it-works.',
      'Cancellations: the rules are on /cancellation-policy.',
      'Safety: people are verified, the item is photographed at handover and a card hold covers damage. See /trust-and-safety.',
      'Listing an item is free: see /list-your-items. It takes a few minutes from a phone. Ajar keeps a commission only when the lister earns.',
      'A person on the team can answer anything else: in this chat or from the Contact page (/contact).',
      ...faq.map((x) => `Q: ${x.question} A: ${x.answer}`)
    ].join('\n'),
    allowed: () => ({ cents: [], percents: percentsIn(faq.map((x) => x.answer).join(' ')) }),
    neverSay: ['guarantee', 'discount', 'free delivery'],
    // Instant reply (REQ-103): an insurance, damage or payment question reads a fixed answer at once, then a person replies.
    escalate: ESCALATE, hold: HOLD,
    tools: {},
    faqs: FAQS, known,
    // items as the marketplace shows them, near the town that was named, else near the visitor (REQ-136). Only pages of this site.
    async items({ text, passed }) {
      const shops = await readShops(), ask = chatAsk(text, allTowns(shops, b.places));
      if (!ask) return null;
      const here = ask.place ? null : await whereNow(shops, b);
      const near = here?.place ? { place: here.place } : here?.lat ? { lat: here.lat, lng: here.lng } : {}, read = (q?: string) => readFeed({ ...ask, ...near, ...(q ? { q } : {}), per: 24 });
      let { rows } = await read();
      if (!rows.length && ask.q?.includes(' ') && /\bor\b|\band\b|,/i.test(text)) ({ rows } = await read(ask.q.split(' ').join(' or ')));   // "a drill or a ladder"
      const cards = rows.filter((r) => !r.external && r.url.startsWith('/')).map((r) => {
        const [price, unit] = priceOf(r), own = !!r.img?.src.startsWith('/'), photo = own ? r.img?.src : r.img?.fallback?.src.startsWith('/') ? r.img.fallback.src : undefined;
        return { id: r.id, name: r.title, meta: [placeOf(r), photo && (!own || r.img?.example) ? 'example photo' : ''].filter(Boolean).join(', '), price: unit ? `${price} ${unit}` : price, href: r.url, ...(photo ? { photo } : {}) };
      });
      const left = cards.filter((c) => !passed.includes(c.id));
      return cards.length ? { cards: left.length ? left : cards, reply: ask.q ? 'This is what I found. View shows the details, or ask us about one.' : 'These are close to you. View shows the details, or ask us about one.' } : null;
    },
    // the same capture the contact form uses, so the team sees the chat lead in Leads and the hub (one implementation)
    async lead(a) {
      const name = typeof a.name === 'string' ? a.name.trim() : '';
      if (!a.email && !a.phone) return { ok: false, missing: 'an email address or a phone number' };
      if (!name) return { ok: false, missing: 'a name' };
      const c = cleanLead({ name, email: a.email, phone: a.phone, message: typeof a.note === 'string' && a.note ? a.note : 'Started in live chat.', source: 'chat', form: 'chat', brand: 'ajar' });
      if (!c.ok) return { ok: false, missing: 'a valid email address or phone number' };
      try {
        const r = await api<{ id: string; new: boolean; staff: string[] }>('lead_create', { ...c.lead, origin: {}, path: '/chat', visitor: await visitorKey(), dedupe: dedupeKey({ ...c.lead, brand: 'ajar' }) });
        if (r.new) await sendEmail('staff_lead_new', r.staff, { id: r.id, form: 'chat' });
        return { ok: true, reference: r.id.slice(0, 8) };
      } catch { return { ok: false, missing: 'a valid email address or phone number' }; }
    },
    leadThanks: (name, ref) => `Thanks${name ? `, ${name}` : ''}. Your message is with our team (reference ${ref}). They will reply by email or phone.`
  };
}

/** The visitor route's dependencies: the assistant answers from the facts and FAQ in plain code, then through the website's AI. */
export async function visitorDeps(): Promise<VisitorDeps> {
  const brand = await ajarChat();
  return {
    db: chatDb,
    choices: () => ['What can I rent?', 'How does it work?', 'What does it cost to list an item?'],
    greeting: () => 'Hi, this is the Ajar assistant. Ask how renting works or about an item, or ask for a person.',
    answer: async (st, text) => codeThenAi(brand, siteAi(), { history: st.history, text, liked: st.liked, passed: st.passed, page: st.page, item: st.item, name: st.name, email: st.email, phone: st.phone }),
    // while the chat waits for a person: a question the FAQ answers is answered at once
    known: (st, text) => siteAnswer(brand, siteAi(), { text, history: st.history, waits: true })
  };
}
