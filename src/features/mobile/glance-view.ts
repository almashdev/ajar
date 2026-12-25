import { isoDay } from '@almash/kit/time';
import { safeGlance, sayer, timeWords, type Board, type BoardChoice, type BoardRow, type GlanceIcon, type GlanceLook, type GlanceTone, type GlanceView, type Live, type Vocab } from '@almash/kit/glance';

// What the phone shows outside the app (REQ-120): the widget, and the Lock Screen and Dynamic Island card of a pickup and a
// return, from the facts of app.glance_facts (0168). A Lock Screen is public, so every text is one of these phrases with a
// rental number, a count or a time in it; the kit takes out anything else. The widget on the Home Screen adds the item's photo. Pure: the app's route and the minute tick share it.
const say = {
  myRentals: 'Your rentals', team: 'Ajar today', rental: 'Rental {ref}', request: 'Request {ref}',
  nextPickup: 'Next pickup', nextDelivery: 'Next delivery', nextArrival: 'On its way to you', nextHandover: 'Next hand-over', nextShipment: 'Next to ship', returnDue: 'Return due', comesBack: 'Comes back', late: 'Late', overdue: 'Return is late',
  pickup: 'Pickup', delivery: 'Delivery', shipping: 'Shipping', giveBack: 'Return',
  pickupToday: 'Pickup today', deliveryToday: 'Delivery today', handoverToday: 'Hand-over today', returnToday: 'Return today', backToday: 'Coming back today',
  at: '{ref} at {time}', dueNow: 'Due now', today: 'Today',
  offer: 'Offer to answer', question: 'Question to answer', pay: 'Sign and pay', newRequest: 'New request', forYou: 'Waiting for you', none: 'No other rentals booked',
  handovers: 'pickups and returns', oneHandover: 'pickup or return', lateReturns: 'Late returns', requests: 'New requests', chats: 'Chats waiting', ids: 'IDs to check', claims: 'Claims to decide', collect: 'Claims to collect', refunds: 'Refunds to approve', leads: 'New leads', noneWaiting: 'Nothing is waiting',
  // Edit Widget, Show: the other boards of the same person; and the note in the corner
  outNow: 'Out now', comingUp: 'Coming up', noneOut: 'Nothing is out', noneBooked: 'Nothing is booked', nLate: '{n} late', nWaiting: '{n} waiting'
} as const;
export const VOCAB: Vocab = { phrases: say };
const t = sayer(VOCAB);
const TZ = 'America/Toronto', HOUR = 3600_000;
const clock = timeWords(TZ);

export interface GlanceRental { id: string; number: string; status: 'confirmed' | 'active'; handoff: string; side: 'renter' | 'lister'; /** 2026-12-25: the pickup day, or the return day once it is out */ day: string; /** the time, when the rental has one */ at: string | null; /** the first photo of the public listing: its storage key */ pic?: string | null }
export type GlanceFacts =
  | { kind: 'none' }
  | { kind: 'member'; rentals: GlanceRental[]; asks: Array<{ id: string; number: string; status: string; pic?: string | null }> }
  | { kind: 'staff'; role: string; off: string[]; handovers: number; late: number; requests: number; chats: number; ids: number; claims: number; collect: number; refunds: number; leads: number };

const dayOf = (ms: number) => isoDay(ms);
const hourOf = (ms: number) => Number(new Date(ms).toLocaleTimeString('en-CA', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' }).slice(0, 2));
const isLate = (r: GlanceRental, now: number) => r.status === 'active' && (r.at ? Date.parse(r.at) < now : r.day < dayOf(now));
/** The item's own public photo, small (src/app/media). Home Screen sizes only: the kit never puts it on the Lock Screen. */
const photo = (r: { pic?: string | null }) => (r.pic ? { pic: `/media/${r.pic}?w=256` } : {});
const page = (r: { id: string }) => `/account/requests/${r.id}`;
/** The clock on the day itself, else the day. Noon UTC is the same date in Toronto. */
const when = (r: GlanceRental, now: number) => { const day = clock.day(r.at ?? `${r.day}T12:00:00Z`, now); return day === say.today && r.at ? clock.clock(r.at) : day; };

/** The note in the corner: what needs somebody and is not what the board says first already. */
const chip = (late: number, waiting: number): Pick<Board, 'chip'> => (late > 0 ? { chip: { text: t('nLate', { n: late }), tone: 'bad' } } : waiting > 0 ? { chip: { text: t('nWaiting', { n: waiting }), tone: 'warn' } } : {});

/** The card of a rental on its pickup day or its return day. A timed one from three hours before to five hours after; any other one between 9 a.m. and 8 p.m. */
function card(r: GlanceRental, now: number): Live | null {
  if (r.handoff === 'shipping') return null; // a parcel: nobody meets, and the carrier has the time
  const at = r.at ? Date.parse(r.at) : null;
  if (at !== null ? now < at - 3 * HOUR || now > at + 5 * HOUR : r.day !== dayOf(now) || hourOf(now) < 9 || hourOf(now) >= 20) return null;
  const back = r.status === 'active', mine = r.side === 'renter', over = at !== null && at <= now;
  const title = back ? (mine ? say.returnToday : say.backToday) : !mine ? say.handoverToday : r.handoff === 'delivery' ? say.deliveryToday : say.pickupToday;
  return {
    kind: back ? 'return' : 'pickup', id: r.id, icon: back ? 'box' : r.handoff === 'delivery' ? 'route' : 'key', title,
    step: r.at ? t('at', { ref: r.number, time: clock.clock(r.at) }) : t('rental', { ref: r.number }), short: over ? say.dueNow : say.today,
    startsAt: null, endsAt: over ? null : r.at, staleAt: null, path: page(r)
  };
}

function member(f: Extract<GlanceFacts, { kind: 'member' }>, now: number): { board: Board | null; more: BoardChoice[]; live: Live[] } {
  const live = f.rentals.map((r) => card(r, now)).filter((l) => l !== null);
  const what = (r: GlanceRental) => (r.status === 'active' ? say.giveBack : r.handoff === 'delivery' ? say.delivery : r.handoff === 'shipping' ? say.shipping : say.pickup);
  const row = (r: GlanceRental): BoardRow => ({ title: t('rental', { ref: r.number }), note: isLate(r, now) ? say.overdue : what(r), time: when(r, now), icon: r.status === 'active' ? 'box' : 'key', tone: isLate(r, now) ? 'bad' : 'quiet', path: page(r), ...photo(r) });
  const ask = { new: say.newRequest, offered: say.offer, needs_info: say.question, accepted: say.pay } as Record<string, string>;
  const asks = f.asks.map((a): BoardRow => ({ title: t('request', { ref: a.number }), note: ask[a.status] ?? say.forYou, time: '', icon: a.status === 'accepted' ? 'done' : 'alert', tone: 'warn', path: page(a), ...photo(a) }));
  if (!f.rentals.length && !asks.length) return { board: null, more: [], live };
  const label = (r: GlanceRental) => (r.status === 'active' ? (r.side === 'renter' ? say.returnDue : say.comesBack)
    : r.side === 'lister' ? (r.handoff === 'shipping' ? say.nextShipment : say.nextHandover) : r.handoff === 'delivery' ? say.nextDelivery : r.handoff === 'shipping' ? say.nextArrival : say.nextPickup);
  const soon = (r: GlanceRental) => (r.at && Date.parse(r.at) > now && Date.parse(r.at) - now < 12 * HOUR ? r.at : null);
  const late = f.rentals.filter((r) => isLate(r, now)).length;
  const board = (title: string, rentals: GlanceRental[], waits: BoardRow[], nothing: string): Board => {
    const [first, ...rest] = rentals, over = !!first && isLate(first, now);
    const lead: Board['lead'] = first && over ? { value: say.late, label: say.overdue, icon: 'alert', tone: 'bad', until: null, path: page(first), ...photo(first) }
      : first ? { value: when(first, now), label: label(first), icon: first.status === 'active' ? 'box' : 'key', tone: 'brand', until: soon(first), path: page(first), ...photo(first) }
        : waits.length ? { value: String(waits.length), label: say.forYou, icon: 'alert', tone: 'warn', until: null, path: waits.length === 1 ? waits[0]!.path : '/account', ...(waits.length === 1 ? photo(f.asks[0]!) : {}) }
          : { value: '0', label: title, icon: 'done', tone: 'brand', until: null, path: '/account' };
    // the first rental, then what waits for this person, then the later rentals
    return { title, path: '/account', lead, rows: [...(first ? [row(first)] : []), ...waits, ...rest.map(row)].slice(0, 3), nothing, ...chip(over && late === 1 ? 0 : late, first || !waits.length ? asks.length : 0) };
  };
  return {
    board: board(say.myRentals, f.rentals, asks, say.none),
    more: [
      { name: say.forYou, board: board(say.forYou, [], asks, say.noneWaiting) },
      { name: say.outNow, board: board(say.outNow, f.rentals.filter((r) => r.status === 'active'), [], say.noneOut) },
      { name: say.comingUp, board: board(say.comingUp, f.rentals.filter((r) => r.status === 'confirmed'), [], say.noneBooked) }
    ],
    live
  };
}

function staff(f: Extract<GlanceFacts, { kind: 'staff' }>): { board: Board; more: BoardChoice[]; live: Live[] } {
  const S = 'support', T = 'trust_safety', F = 'finance', M = 'marketing';
  // the same desks as Today in the portal (src/features/staff/today.ts), what is most pressing first
  const lines: Array<[n: number, title: string, icon: GlanceIcon, tone: GlanceTone, path: string, area: string, roles: string[]]> = [
    [f.late, say.lateReturns, 'alert', 'bad', '/staff/live', 'rentals', [S, T]],
    [f.chats, say.chats, 'chat', 'warn', '/staff/chat', 'rentals', [S]],
    [f.claims, say.claims, 'alert', 'warn', '/staff/claims', 'rentals', [T]],
    [f.ids, say.ids, 'person', 'warn', '/staff/id-checks', 'users', [T]],
    [f.refunds, say.refunds, 'done', 'warn', '/staff/approvals', 'payments', []],
    [f.collect, say.collect, 'done', 'warn', '/staff/claims', 'rentals', [F]],
    [f.requests, say.requests, 'key', 'brand', '/staff/requests', 'rentals', [S]],
    [f.leads, say.leads, 'person', 'brand', '/staff/leads', 'users', [S, M]]
  ];
  const n = (x: number) => String(Math.min(x, 9999));
  const mine = (area: string, roles: string[]) => !f.off.includes(area) && (f.role === 'admin' || roles.includes(f.role));
  const line = ([count, title, icon, tone, path]: (typeof lines)[number]): BoardRow => ({ title, note: '', time: n(count), icon, tone, path });
  const desks = lines.filter(([, , , , , area, roles]) => mine(area, roles)), rows = desks.filter(([count]) => count > 0).map(line);
  const board = (lead: Board['lead'], first?: BoardRow): Board => {
    const rest = rows.filter((r) => r.title !== first?.title), has = (title: string, count: number) => (rest.some((r) => r.title === title) ? count : 0);
    return { title: say.team, path: '/staff', lead, rows: rest.slice(0, 3), nothing: say.noneWaiting, ...chip(has(say.lateReturns, f.late), has(say.chats, f.chats)) };
  };
  const led = (r: BoardRow) => board({ value: r.time, label: r.title, icon: r.icon, tone: r.time === '0' ? 'brand' : r.tone, until: null, path: r.path }, r);
  // the day's pickups and returns lead for the desk that has them; for another desk the most pressing line does
  const first = mine('rentals', [S]) ? board({ value: n(f.handovers), label: f.handovers === 1 ? say.oneHandover : say.handovers, icon: 'calendar', tone: 'brand', until: null, path: '/staff' })
    : rows[0] ? led(rows[0]) : board({ value: '0', label: say.noneWaiting, icon: 'done', tone: 'brand', until: null, path: '/staff' });
  // any desk of this person can lead instead; six fit, so an Admin's list leaves out the two that Finance and Marketing look after
  const picks = f.role === 'admin' ? desks.filter(([, title]) => title !== say.collect && title !== say.leads) : desks;
  return { board: first, more: picks.length > 1 ? picks.map((l) => ({ name: l[1], board: led(line(l)) })) : [], live: [] };
}

/** The phone's view of one person, with everything that may not be on a Lock Screen taken out. */
export function glanceView(f: GlanceFacts, now = Date.now()): { view: GlanceView; refused: string[] } {
  const v = f.kind === 'member' ? member(f, now) : f.kind === 'staff' ? staff(f) : { board: null, more: [], live: [] };
  return safeGlance({ at: new Date(now).toISOString(), ...v }, VOCAB);
}

/** What a phone says about itself, with anything odd left out. The person comes from the token of the request, never from here. */
export function readPhone(b: Record<string, unknown>) {
  const s = (v: unknown, re: RegExp) => (typeof v === 'string' && re.test(v) ? v : null);
  return { token: s(b.token, /^\S{20,4096}$/), platform: b.platform === 'android' ? 'android' as const : 'ios' as const, app: s(b.app, /^[0-9.]{1,20}$/), start: s(b.start, /^[0-9a-fA-F]{20,600}$/), draws: b.draws !== false };
}
/** app.glance_card_put's own checks decide; this only keeps the shape. */
export function readCard(b: Record<string, unknown>): Record<string, string | null> | null {
  const token = readPhone(b).token;
  if (!token) return null;
  if (b.over === 'swiped' || b.over === 'done') return { token, over: b.over };
  if (typeof b.key !== 'string' || !/^(pickup|return):[A-Za-z0-9-]{1,64}$/.test(b.key) || typeof b.activity !== 'string' || !b.activity) return null;
  return { token, key: b.key, activity: b.activity.slice(0, 80), live: typeof b.live === 'string' ? b.live.slice(0, 600) : null };
}

/** The card's colours when the server starts it: the app's own (apps/ajar-native/src/theme.ts; a test keeps them the same). */
export const LOOK: GlanceLook = {
  name: 'Ajar', scheme: 'ajar', symbol: 'key.fill',
  light: { bg: '#FFFFFF', card: '#F3ECDD', text: '#1F2A27', dim: '#55625E', brand: '#12322B', good: '#1E6B4A', warn: '#A14A00', bad: '#A3271D' },
  dark: { bg: '#17241F', card: '#1F2F29', text: '#ECF2EF', dim: '#A9B8B2', brand: '#7FC8B4', good: '#6FCF9F', warn: '#F0A060', bad: '#F08A80' }
};
/** The first app version that can draw a card. */
export const GLANCE_MIN_APP = '1.1.0';
