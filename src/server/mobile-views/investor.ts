// The investor portal of the store app (REQ-094) and the promoted-listing link. Sign-in, documents and sign-out are the
// kit's own investor routes, given the app's request; the database checks the investor's session on every call.
import type { Block } from '@almash/kit/native-app/view';
import { documentGet, fileSize, investorCookie, linkGet, longDate, shownKinds, signInPost, signOutPost, versionLine, type Library } from '@almash/kit/investor';
import { appUrl } from '@/lib/env';
import { BUSINESS, investorDeps, investorFeedItems, markNoticesRead, readLibrary } from '@/server/investor';
import { appCall } from '@/server/app-context';
import { withinLimit } from '@/server/account';
import { GET as promoClick } from '@/app/sp/[id]/route';
import { fileLink } from './account/common';
import { refuse, view, type Ctx } from './registry';

const inv = (c: Ctx) => c.investor!;
const cookieReq = (cookie: string) => new Request(appUrl(), { method: 'POST', headers: { cookie: `${investorCookie(investorDeps())}=${cookie}` } });
const UUID = /^[0-9a-f-]{36}$/;

async function open(c: Ctx) {
  const item = String(c.body.item ?? '');
  if (!UUID.test(item)) return refuse('not_found', 'That document was not found.', 404);
  const res = await documentGet(investorDeps(), cookieReq(inv(c).cookie), item);
  const to = res.headers.get('location');
  if (!to) return refuse('not_found', 'That document was not found.', 404);
  if (to.startsWith('https://')) return { to };
  return { file: { url: await fileLink(to, null), name: 'ajar-document.pdf', mime: 'application/pdf' } };
}
const docs = (lib: Library, limit = Infinity): Block[] => {
  const out: Block[] = []; let left = limit;
  for (const k of shownKinds(lib)) {
    if (left <= 0) break;
    const items = k.items.slice(0, left); left -= items.length;
    out.push({ t: 'h3', text: k.label }, ...items.flatMap((i): Block[] => [{ t: 'p', text: i.title }, { t: 'quiet', text: `${versionLine(i)}${i.size_bytes ? `, ${fileSize(i.size_bytes)}` : ''}` }, { t: 'button', label: i.file_kind === 'link' ? `Open deck: ${i.title}` : `Open PDF: ${i.title}`, kind: 'quiet', act: { act: 'open', label: 'Open', params: { item: i.id } } }]));
  }
  return out.length ? out : [{ t: 'quiet', text: 'The documents are being prepared. Each one is emailed to you as it is added.' }];
};
const feed = (releases: number, points: number): Block[] => {
  const rows = investorFeedItems().slice(0, releases);
  return [{ t: 'h2', text: `What's new at ${BUSINESS}` }, ...(rows.length ? rows.flatMap((f): Block[] => [{ t: 'h3', text: f.title }, { t: 'quiet', text: f.date ? longDate(f.date) : 'built, going live soon' }, { t: 'bullets', items: f.points.slice(0, points) }]) : [{ t: 'quiet', text: 'The first release notes appear here as they are written.' } as Block])];
};

view({
  route: '/investor', auth: 'investor',
  get: async (c) => ({ title: `Hello ${inv(c).me.name.split(/\s+/)[0]}`, path: '/investor', blocks: [
    { t: 'quiet', text: `Your ${BUSINESS} documents and what each release added.` }, { t: 'h2', text: 'Latest documents' }, ...docs(await readLibrary(inv(c).cookie), 4),
    { t: 'button', label: 'Every document', kind: 'quiet', to: '/investor/documents' }, ...feed(3, 3), { t: 'button', label: 'Every update', kind: 'quiet', to: '/investor/updates' },
    { t: 'button', label: 'Sign out', kind: 'quiet', act: { act: 'out', label: 'Sign out' } }
  ] }),
  acts: { open, out: async (c) => {
    await signOutPost(investorDeps(), cookieReq(inv(c).cookie));
    const app = appCall()!; app.investor = null; app.ended = true;
    return { message: 'You are signed out.', to: '/investor/sign-in' };
  } }
});
view({
  route: '/investor/documents', auth: 'investor',
  get: async (c) => ({ title: 'Documents', path: '/investor/documents', blocks: [{ t: 'quiet', text: 'The business plan, the financial forecast, the pitch deck and the feature decks, at their latest version.' }, ...docs(await readLibrary(inv(c).cookie))] }),
  acts: { open }
});
view({
  route: '/investor/documents/:id', auth: 'investor',
  get: async (c) => ({ title: 'Document', blocks: [{ t: 'button', label: 'Open the document', kind: 'primary', act: { act: 'open', label: 'Open', params: { item: c.params.id ?? '' } } }, { t: 'button', label: 'Every document', kind: 'quiet', to: '/investor/documents' }] }),
  acts: { open }
});
view({
  route: '/investor/updates', auth: 'investor',
  get: async (c) => {
    const { me, cookie } = inv(c);
    await markNoticesRead(cookie);
    return { title: 'Updates', path: '/investor/updates', blocks: [
      ...(me.notices.length ? [{ t: 'list', title: 'Document notices', items: me.notices.map((n) => ({ id: `${n.item}-${n.version}`, title: `${n.title}, version ${n.version}`, detail: longDate(n.at), ...(n.read ? {} : { badge: { text: 'New', tone: 'accent' as const } }), to: `/investor/documents/${n.item}` })) } as Block] : []),
      ...feed(Infinity, 6)
    ] };
  }
});

view({
  route: '/investor/sign-in', auth: 'public',
  get: async (c) => ({ title: `${BUSINESS} investor portal`, path: '/investor/sign-in', blocks: c.investor ? [{ t: 'button', label: 'Open the portal', kind: 'primary', to: '/investor' }] : [
    { t: 'form', id: 'investor', submit: { act: 'send', label: 'Email me a sign-in link' }, fields: [{ id: 'email', kind: 'email', label: 'Email address', required: true }] },
    { t: 'quiet', text: 'No password: each sign-in is a one-time link sent to the address on your invitation.' }
  ] }),
  acts: { send: async (c) => {
    // the website's form has no robot check; the app still has its own limits
    if (!(await withinLimit('app-investor-link', 5, '15 minutes')) || !(await withinLimit('app-investor-link-all', 60, '1 hour', 'all'))) return refuse('rate', 'Too many tries. Wait a few minutes.', 429);
    const res = await signInPost(investorDeps(), new Request(appUrl(), { method: 'POST', body: new URLSearchParams({ email: String(c.body.email ?? '') }) }));
    if (res.headers.get('location')?.includes('error=')) return refuse('refused', 'Enter the email address your invitation went to.', 422);
    return { message: 'If that address belongs to an investor, a sign-in link is on its way. It works once, for 30 minutes.' };
  } }
});
// The emailed link, opened in the app: nothing is used until the person presses the button.
view({
  route: '/investor/in/:token', auth: 'public',
  get: async () => ({ title: `${BUSINESS} investor portal`, blocks: [{ t: 'button', label: 'Sign in', kind: 'primary', act: { act: 'use', label: 'Sign in' } }] }),
  acts: { use: async (c) => {
    const res = await linkGet(investorDeps(), c.params.token ?? '');
    const token = new RegExp(`${investorCookie(investorDeps())}=([A-Za-z0-9_-]{43});`).exec(res.headers.get('set-cookie') ?? '')?.[1];
    if (!token) return refuse('refused', 'That sign-in link was used or has expired. Ask for a new one.', 422);
    const app = appCall()!; app.investor = token; app.issued = `i.${token}`;
    return { to: '/investor' };
  } }
});

// A click on a promoted listing (/sp/<id>): counted by the website's own route, then on to the listing.
view({
  route: '/sp/:id', auth: 'public',
  get: async (c) => {
    const res = await promoClick(c.req, { params: Promise.resolve({ id: c.params.id ?? '' }) });
    const at = new URL(res.headers.get('location') ?? '/', appUrl()).pathname;
    return { title: 'Sponsored listing', blocks: [{ t: 'button', label: at.startsWith('/listing/') ? 'See the listing' : 'Browse rentals', kind: 'primary', to: at.startsWith('/listing/') ? at : '/rent' }] };
  }
});
