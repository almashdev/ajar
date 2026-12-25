import 'server-only';
import { sha256 } from '@almash/kit/src/auth/crypto.ts';
import { runLive, type LivePhone } from '@almash/kit/glance';
import { api } from '@/lib/db/repo';
import { pushSender } from '@/integrations/push';
import { GLANCE_MIN_APP, glanceView, LOOK, readCard, readPhone, type GlanceFacts } from '@/features/mobile/glance-view';
import { ApiRefusal } from '@/server/mobile-views/registry';

const view = (facts: GlanceFacts) => {
  const r = glanceView(facts);
  if (r.refused.length) console.error('glance: not for a Lock Screen', r.refused); // says what and why, never the text
  return r.view;
};
/** An investor: nothing to show outside the app. */
const NOTHING = { view: { at: '', board: null, live: [] }, showing: null, seen: [] };
type Who = { account_id?: string; staff_id?: string };

/** The app says which phone it is and reads what the widget and the card show. Nobody signed in: that phone is forgotten. */
export async function glanceOpen(who: Who | null, body: Record<string, unknown>, { investor = false, expired = false, session = null as string | null } = {}) {
  const phone = readPhone(body);
  if (!who) {
    if (phone.token) await api('glance_forget', { token: phone.token, expired });
    if (investor) return NOTHING;
    throw new ApiRefusal('auth', 'Sign in to continue.', 401);
  }
  const r = await api<{ facts: GlanceFacts; showing: string | null; seen: string[] }>('glance_open', { ...phone, ...who, session: session && sha256(session) });
  return { view: view(r.facts), showing: r.showing, seen: r.seen };
}
/** The app says that a card runs, or that it is gone. */
export async function glanceCard(who: Who, body: Record<string, unknown>) {
  const card = readCard(body);
  if (!card) throw new ApiRefusal('bad_request', 'That card could not be read.', 400);
  return api<{ ok: boolean }>('glance_card', { ...card, ...who });
}

/** Each minute: the phones that are due or that a change just touched (0168). A card is started, changed or ended through Firebase while the app is closed. */
export async function runGlance(): Promise<unknown> {
  const sender = pushSender();
  if (!sender) return { held: true };
  return runLive({
    due: (limit) => api<LivePhone[]>('glance_due', { limit }),
    view: async (who) => view(await api<GlanceFacts>('glance_facts', { who })),
    send: (d) => sender.sendLive(d),
    done: (results) => api('glance_result', { results })
  }, { look: LOOK, minApp: GLANCE_MIN_APP });
}
