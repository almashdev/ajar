import type { Block, Item, ViewDoc } from '@almash/kit/native-app/view';
import { api } from '@/lib/db/repo';
import { STATUS_WORDS, dayRange } from '@/lib/format';
import { readQuery } from '@/features/feed/query';
import { featuredHome } from '@/server/site';
import { view } from '../registry';
import { feedBlocks } from './feed';
import { sendWanted } from './shops';

// The app's home screen (REQ-094). Not the website's home page: a phone opens on what the person does next. What waits
// for them (a lister's requests, a renter's offers and pickups) under the search box, then the marketplace itself.
interface Req { id: string; number: string; status: string; start_date: string; end_date: string; title: string; other_first: string }
/** What each state asks of the person looking at it; a state that asks nothing is not listed. */
const LISTER: Record<string, string> = { new: 'wants to rent it. Answer the request', confirmed: 'picks it up', active: 'has it', returned: 'returned it. Check it' };
const RENTER: Record<string, string> = { needs_info: 'asked you a question', offered: 'made you an offer', accepted: 'said yes. Sign and pay to book it', confirmed: 'is ready for your pickup', active: 'expects it back' };
const FIRST = ['new', 'offered', 'accepted', 'needs_info', 'returned', 'active', 'confirmed'];
function waiting(rows: Req[], words: Record<string, string>): Array<Item & { order: number }> {
  return rows.filter((r) => words[r.status]).map((r) => ({ id: r.id, title: r.title, detail: `${r.other_first} ${words[r.status]}. ${dayRange(r.start_date, r.end_date)}`, to: `/account/requests/${r.id}`,
    badge: ['new', 'offered', 'accepted', 'needs_info'].includes(r.status) ? { text: 'Your turn', tone: 'warn' as const } : { text: STATUS_WORDS[r.status] ?? r.status, tone: 'ok' as const }, order: FIRST.indexOf(r.status) }));
}
view({
  route: '/', auth: 'public', acts: { wanted: sendWanted },
  get: async (c): Promise<ViewDoc> => {
    const q = readQuery(Object.fromEntries(c.query));
    if (q.page > 1) return { title: 'Rent it nearby', blocks: await feedBlocks(c, { base: '/', q }) };
    const a = c.member, feat = await featuredHome(), mine = a ? await api<{ listings: Array<{ status: string }>; received: Req[]; sent: Req[] }>('account_home', { account_id: a.id }) : null;
    const todo = mine ? [...waiting(mine.received, LISTER), ...waiting(mine.sent, RENTER)].sort((x, y) => x.order - y.order) : [];
    const lister = !!mine && (mine.listings.length > 0 || a!.lister_status !== 'none');
    const blocks: Block[] = [];
    if (todo.length) blocks.push({ t: 'list', title: 'Waiting for you', items: todo.slice(0, 4).map(({ order: _, ...x }) => x) });
    if (todo.length > 4) blocks.push({ t: 'button', label: `See all ${todo.length}`, kind: 'quiet', to: '/account' });
    if (lister && !todo.length) blocks.push({ t: 'quiet', text: 'Nothing waits for you. New requests show here first.' });
    return { title: a ? `Hi ${a.first}` : 'Rent it nearby', path: '/', blocks: [...await feedBlocks(c, { base: '/', q, top: blocks, paid: feat }), { t: 'button', label: lister ? 'List another item' : 'List an item and earn', kind: 'quiet', to: a ? '/account/listings/new' : '/list-your-items' }, ...(a ? [] : [{ t: 'button', label: 'How renting works', kind: 'quiet', to: '/how-it-works' } as Block])] };
  }
});
