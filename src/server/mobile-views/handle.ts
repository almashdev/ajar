import 'server-only';
// GET/POST /api/m/v1/v/<path>, GET /api/m/v1/session and staff sign-in (/api/m/v1/auth/staff/*). The bearer token says
// who is asking: "s." a staff session, "i." an investor session, else a member session. Each is checked the same way as
// the website's cookie (currentAccount, currentStaff, currentInvestor), inside the app's request context.
import type { ViewDoc } from '@almash/kit/native-app/view';
import { api, said } from '@/lib/db/repo';
import { keepAppError } from '@/server/app-errors';
import { inApp, type AppCall } from '@/server/app-context';
import { currentAccount, withinLimit } from '@/server/account';
import { currentStaff } from '@/server/staff';
import { currentInvestor } from '@/server/investor';
import { ApiRefusal, find, type Ctx } from './index';
import { staffExchange, staffSignOut, staffStart } from './staff-signin';
import { badSegment } from './staff/rules';
import { pictureRows, type Pics } from './row-photos';
import { appUrl } from '@/lib/env';
import { uploadKey } from '@/server/uploads';
import { glanceCard, glanceOpen } from '@/server/glance';
import { alertSeen } from '@/server/alert-seen';
import { liveMap } from '@/server/live-map';
import { appVoice, MAX_VOICE_BYTES, VOICE_DAILY_CAP } from '@almash/kit/dictation';
import { bugReport } from '@/server/bug-report';

const MAX_JSON = 64 * 1024, MAX_UPLOAD = 12 * 1024 * 1024, MAX_BUG = 32 * 1024 * 1024;
export type Out = { status: number; body: Record<string, unknown> };

export function readToken(header: string | null): AppCall {
  const call: AppCall = { member: null, staff: null, investor: null, issued: null, ended: false };
  const m = /^Bearer ([\x21-\x7e]{40,4000})$/.exec(header ?? '');
  if (!m) return call;
  const t = m[1]!;
  if (t.startsWith('s.')) call.staff = t.slice(2);
  else if (t.startsWith('i.')) call.investor = t.slice(2);
  else if (/^[A-Za-z0-9_-]{43}$/.test(t)) call.member = t;
  return call;
}

/** The body, read with a byte limit: a chunked request names no length, so the header alone cannot cap it. */
async function capped(req: Request, max: number): Promise<Buffer> {
  const tooLarge = () => new ApiRefusal('bad_request', 'That is too large to send.', 413);
  if (Number(req.headers.get('content-length') ?? '0') > max) throw tooLarge();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (const reader = req.body?.getReader(); reader;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel(); throw tooLarge(); }
    parts.push(value);
  }
  return Buffer.concat(parts);
}

async function body(req: Request): Promise<Record<string, unknown>> {
  if (req.method !== 'POST') return {};
  const type = req.headers.get('content-type') ?? '';
  if (/^multipart\/form-data/i.test(type)) return Object.fromEntries((await new Response(new Uint8Array(await capped(req, MAX_UPLOAD)), { headers: { 'content-type': type } }).formData()).entries());
  const text = (await capped(req, MAX_JSON)).toString('utf8');
  let v: unknown = {};
  try { v = text ? JSON.parse(text) : {}; } catch { throw new ApiRefusal('bad_request', 'That request could not be read.', 400); }
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

const LIVE = /^\/account(\/(updates|leads|orders|payouts|requests\/[^/]+))?$/;
const rowPics: Pics = (ask) => api<Record<string, string>>('listing_pics', ask);
const signIn = () => new ApiRefusal('auth', 'Sign in to continue.', 401);

async function answer(req: Request, url: URL, segments: string[], call: AppCall): Promise<unknown> {
  const route = `${req.method} ${segments.join('/')}`;
  const [member, staff, investor] = await Promise.all([call.member ? currentAccount() : null, call.staff ? currentStaff() : null, call.investor ? currentInvestor() : null]);
  // a pick of many photos is one request a photo: files have their own count, so they never use up that of the buttons
  const kind = req.method === 'GET' ? 'view' : (member || staff) && uploadKey(req.headers) && /^multipart\/form-data/i.test(req.headers.get('content-type') ?? '') ? 'file' : 'act';
  if (!(await withinLimit(`m:${kind}`, kind === 'act' ? 40 : 240, '1 minute', member?.id ?? staff?.id))) throw new ApiRefusal('rate', 'Too many requests. Wait a moment.', 429);
  // `unread` is the count on the app's Updates tab and icon; `id` says whose files wait on this phone (kit uploads)
  if (route === 'GET session') return { id: member?.id ?? staff?.id ?? null, unread: member ? (await api<{ unread: number }>('updates', { account_id: member.id, limit: 1 }).catch(() => ({ unread: 0 }))).unread ?? 0 : 0, roles: [...(member ? ['member'] : []), ...(staff ? ['staff', staff.role] : []), ...(investor ? ['investor'] : [])] };
  if (route === 'POST auth/staff/start') return staffStart();
  if (route === 'POST auth/staff/exchange') return staffExchange(await body(req));
  if (route === 'POST auth/staff/sign-out') return staffSignOut(call.staff);
  // the widget and the Lock Screen card (REQ-120), and a team member's alerts on this phone: whose they are comes from the token
  const who = member ? { account_id: member.id } : staff ? { staff_id: staff.id } : null;
  if (route === 'POST glance') return glanceOpen(who, await body(req), { investor: !!investor, expired: !!call.staff, session: call.member });
  if (segments[0] === 'push' || segments[0] === 'glance') {
    if (!who) throw signIn();
    const b = await body(req);
    if (route === 'POST glance/card') return glanceCard(who, b);
    const token = typeof b.token === 'string' && b.token.length >= 20 ? b.token.slice(0, 4096) : null;
    if (route === 'POST push' && !token) throw new ApiRefusal('bad_request', 'This phone did not give an alert address. Try again.', 400);
    if (route === 'POST push') return api('push_register', { ...who, token, platform: b.platform === 'android' ? 'android' : 'ios', device: String(b.device ?? 'Phone').slice(0, 80) });
    if (route === 'POST push/remove') return api('push_unregister', { ...who, token, id: null });
  }
  // the Live map asks by itself (?now=1, ?since=); a 403 takes the visitors off the phone's screen, and that is `not_found` there
  if (route === 'GET live-map') {
    const r = await liveMap.GET(req), d = (await r.json()) as { error?: string };
    if (!r.ok) throw new ApiRefusal(r.status === 401 ? 'auth' : r.status === 403 ? 'not_found' : 'refused', d.error ?? 'The map could not be read.', r.status);
    return d;
  }
  // a bug report and its pictures, as from the website: the same route, with the person of the token
  if (route === 'POST bug-report') {
    if (!staff) throw signIn();
    const r = await bugReport(new Request(req.url, { method: 'POST', headers: req.headers, body: new Uint8Array(await capped(req, MAX_BUG)) })), b = (await r.json()) as { ok: boolean; message?: string; data?: unknown };
    if (!b.ok) throw new ApiRefusal(r.status === 429 ? 'rate' : 'refused', b.message ?? 'The report was not sent.', r.status);
    return b.data;
  }
  if (segments[0] !== 'v') throw new ApiRefusal('not_found', 'Not found.', 404);
  if (segments.slice(1).some(badSegment)) throw new ApiRefusal('not_found', 'That page does not exist.', 404);
  const path = `/${segments.slice(1).join('/')}`;
  const hit = find(path);
  if (!hit) throw new ApiRefusal('not_found', 'That page does not exist.', 404);
  const { auth } = hit.def;
  if ((auth === 'member' && !member) || (auth === 'investor' && !investor) || ((auth === 'staff' || auth === 'admin') && !staff)) throw signIn();
  if (auth === 'admin' && staff!.role !== 'admin') throw new ApiRefusal('refused', 'Only an Admin can open this.', 403);
  const query = new URLSearchParams(url.search);
  const act = query.get('act');
  query.delete('act');
  const ctx: Ctx = { params: hit.params, query, body: await body(req), path, req, member, staff, investor };
  if (req.method === 'GET') {
    // the page a staff member opened in the app reads the alerts that point at it, as on the website
    if (staff && (auth === 'staff' || auth === 'admin')) await alertSeen(staff.id, [], query.size ? `${path}?${query}` : path);
    const doc = await pictureRows(await hit.def.get(ctx), appUrl(), rowPics);
    // the pages of a member that change by themselves are read again while they are open, as on the website (0294)
    return auth === 'member' && LIVE.test(path) ? { live: 30, ...doc } : doc;
  }
  const fn = act && hit.def.acts && Object.hasOwn(hit.def.acts, act) ? hit.def.acts[act] : null;
  if (!fn) throw new ApiRefusal('bad_request', 'Unknown action.', 400);
  return fn(ctx);
}

/** What a screen shows instead of a bare error line: where to sign in, or where to go from a page that is gone. */
function errorDoc(code: string, path: string): ViewDoc | undefined {
  const staff = /^\/(staff|admin)(\/|$)/.test(path), investor = /^\/investor(\/|$)/.test(path);
  if (code === 'auth') return { title: 'Sign in to open this', blocks: [
    { t: 'p', text: staff ? 'This page is for the Ajar team.' : investor ? 'This page is for investors.' : 'Your rentals, listings, messages and saved items are in your account.' },
    { t: 'button', label: staff ? 'Team sign-in' : 'Sign in', kind: 'primary', to: staff ? '/staff-sign-in' : investor ? '/investor/sign-in' : `/sign-in?next=${encodeURIComponent(path)}` },
    ...(staff || investor ? [] : [{ t: 'button' as const, label: 'Create an account', kind: 'quiet' as const, to: `/create-account?next=${encodeURIComponent(path)}` }]) ] };
  if (code === 'not_found') return { title: 'That page is not here', blocks: [{ t: 'p', text: 'It may have been taken down, or the link is old.' }, { t: 'button', label: 'Search rentals', kind: 'primary', to: '/search' }, { t: 'button', label: 'Go to the home screen', kind: 'quiet', to: '/' }] };
  return undefined;
}

/** Speak instead of typing, for a member or the team: the clip becomes words and is thrown away. */
const MEMBER_CLIPS = 20;
async function voice(req: Request, call: AppCall): Promise<Out> {
  const [m, s] = await Promise.all([call.member ? currentAccount() : null, call.staff ? currentStaff() : null]);
  // a signed-in person's clip, read only up to the largest one
  const clip = req.method === 'POST' && (m || s) ? new Request(req.url, { method: 'POST', headers: { 'content-type': req.headers.get('content-type') ?? '' }, body: new Uint8Array(await capped(req, MAX_VOICE_BYTES + 64 * 1024)) }) : req;
  return appVoice(clip, { who: m?.id ?? s?.id ?? null, within: (id) => withinLimit('voice', s ? VOICE_DAILY_CAP : MEMBER_CLIPS, '1 day', id), env: process.env });
}

export async function handleViews(req: Request, url: URL, segments: string[]): Promise<Out> {
  const call = readToken(req.headers.get('authorization'));
  if (segments[0] === 'voice' && segments.length === 1) return inApp(call, () => voice(req, call).catch((e): Out => { if (e instanceof ApiRefusal) return { status: e.status, body: { ok: false, code: e.code, error: e.message } }; throw e; }));
  // the app keeps a new token, or forgets the old one, from `session` on the answer
  const ok = (data: unknown): Out => ({ status: 200, body: { ok: true, data: call.issued || call.ended ? { ...(data as object), session: call.issued } : data } });
  const refused = (status: number, code: string, error: string): Out => {
    const doc = req.method === 'GET' && segments[0] === 'v' ? errorDoc(code, `/${segments.slice(1).join('/')}`) : undefined;
    return { status, body: { ok: false, code, error, ...(doc ? { doc } : {}) } };
  };
  return inApp(call, async () => {
    try { return ok(await answer(req, url, segments, call)); }
    catch (e) {
      const digest = String((e as { digest?: unknown })?.digest ?? '');
      // an action that redirects or refuses the page the Next.js way
      if (digest.startsWith('NEXT_REDIRECT')) return ok({ to: digest.split(';')[2] });
      if (digest.startsWith('NEXT_HTTP_ERROR_FALLBACK;404')) return refused(404, 'not_found', 'That page does not exist.');
      if (e instanceof ApiRefusal) return refused(e.status, e.code, e.message);
      console.error(e);
      await keepAppError(e, req);
      return { status: 422, body: { ok: false, code: 'refused', error: said(e) } };
    }
  });
}
