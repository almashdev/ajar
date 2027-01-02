import { INDEXNOW_ENDPOINT, indexNowBody, indexNowKey } from '@almash/kit/src/seo/indexnow.ts';
import 'server-only';
import { claimsDue } from '@/server/claim';
import { signDocs } from '@/server/sign-docs';
import { type Job } from '@almash/kit/src/platform/tick.ts';
import { tickWithHeal } from '@almash/kit/heal';
import { adminDigest, type DigestLine } from '@almash/kit/src/email/admin-digest.ts';
import { rentalInvite, type RentalInvite } from '@/lib/ics';
import { runOutbox, sesSender, type OutboxRow, type Senders } from '@almash/kit/src/email/outbox.ts';
import { sesConfig } from '@almash/kit/src/email/ses.ts';
import { runGscSyncNow } from '@almash/kit/src/seo/gsc-google.ts';
import { setWrittenPattern, type Begin } from '@almash/kit/src/seo/gsc-sync.ts';
import { gscConfig, gscFetch, gscMode } from '@/integrations/gsc';
import { pushSender } from '@/integrations/push';
import { runGlance } from '@/server/glance';
import { phoneAlertsRefused, type FcmDue } from '@almash/kit/push';
import { chargeCardOnFile, queueManualPayouts, runPayouts } from '@almash/kit/src/payments/flows.ts';
import { cardIn, payDb, payments, paymentsReady } from '@/integrations/payments';
import { dropHolds, giveBack, placeHold, renewHolds, type HoldDue } from '@/server/deposit-hold';
import { sendAirwallexPayouts } from '@/server/payouts';
import { api, repo } from '@/lib/db/repo';
import { runPhotoRenders } from '@almash/kit/photos';
import { renderProviders } from '@/integrations/renders';
import { storage } from '@/integrations/storage';
import { appUrl, env } from '@/lib/env';
import { sendAll, sendEmail, type Notice } from '@/server/mail';
import { renderEmail } from '@/emails/templates';
import { runPdfJobs, signedCopyHandler } from '@almash/kit/src/esign/flow.ts';
import { documents, esign } from '@/integrations/esign';
import { hubConfigured, hubPost } from '@/integrations/hub';
import { fetchRates } from '@/integrations/fx';
import { finishPath, FORM_WORDS } from '@/features/leads/names';
import { unsubscribeUrl } from '@/server/unsub';
import { runGreetings, type GreetingRow } from '@almash/kit/greetings/model';
import { runNotes } from '../notes';
import { watchPayPage } from '@/server/page-watch';
import { didOf } from './did';
import { readBoook } from '@/server/supply';
import { matchEtransfers } from '@/server/etransfers';
import { saveCars, sendCars } from '@/server/cars';
import { parseFeed } from '@/lib/ical';
import { readPublicText } from '@/server/public-fetch';
import { todayIso, torontoOffsetMinutes } from '@/lib/dates';
import { fetchRentalBusinesses } from '@/integrations/osm/overpass';

// The minute tick (called by the server's scheduler with the shared secret): database upkeep and alerts, the email
// outbox, IndexNow, phone alerts, visitor signals (the hot-visitor alert), the Search Console sync and site health. One failing job
// never stops the next; every outcome is reported to the database, which decides when a failure is worth an email.
interface Due { rows: OutboxRow[]; suppressed: string[]; ses_today: number; resend_today: number; from_name: string; from_address: string; ses_cap: number; resend_cap: number }

// Calendar sync (rows 66 and 68): read other sites' feeds of a listing and turn their busy days into blocks. Only
// public https addresses, 10 seconds and 1 MB at most per feed (src/server/public-fetch.ts).
async function readFeed(url: string) {
  const text = await readPublicText(url, 'text/calendar');
  if (!text.includes('BEGIN:VCALENDAR')) throw new Error('That link is not a calendar (.ics) feed.');
  return parseFeed(text, todayIso());
}
async function ical(): Promise<unknown> {
  const due = await api<Array<{ id: string; url: string }>>('ical_due', { limit: 10 });
  let read = 0, failed = 0;
  for (const d of due) {
    let r: { notices?: Array<{ code: string; to: string[]; data: Record<string, unknown> }> };
    try { r = await api('ical_result', { id: d.id, events: await readFeed(d.url) }); read++; }
    catch (e) { failed++; r = await api('ical_result', { id: d.id, error: e instanceof Error ? e.message.slice(0, 300) : 'The calendar could not be read.' }); }
    await sendAll(r.notices);
  }
  return { read, failed };
}

/** Unsent forms become leads, claims without contact end, follow-ups turn into To dos, and one email helps to finish a form (0160). */
async function leadFollow(): Promise<unknown> {
  const r = await api<{ staff: string[]; new: Array<{ id: string; form: string }>; finish: Array<{ to: string; form: string; about: string | null }>; todos: number; freed: number; won: number }>('lead_follow');
  for (const l of r.new) await sendEmail('staff_lead_new', r.staff, { id: l.id, what: `${(FORM_WORDS[l.form] ?? 'a form').toLowerCase()} not sent` });
  for (const f of r.finish) await sendEmail('renter_finish_request', f.to, { form: f.form, path: finishPath(f.form, f.about), unsubscribe: unsubscribeUrl(f.to) });
  return { new: r.new.length, emails: r.finish.length, todos: r.todos, freed: r.freed, won: r.won };
}

/** Emails about a moment (0264): offers, starts, leads, fees; and every quarter of an hour balances, payouts, the week and offers by email.
 *  The database decides who hears what, once. */
async function notices(call: 'notice_moments' | 'notice_rounds' | 'people_rounds'): Promise<unknown> {
  return { notices: await sendAll((await api<{ notices: Notice[] }>(call)).notices) };
}

/** REQ-132: a greeting on every holiday. Without a mailing address the database opens nothing. */
async function greetings(): Promise<unknown> {
  const o = await api<{ state: string; address: string }>('greeting_open');
  if (!o.address) return { held: o.state };
  return runGreetings({ open: async () => o.state, next: (limit) => api<GreetingRow[]>('greeting_next', { limit }), queue: async (row, w) => {
    const m = renderEmail('holiday_greeting', { greeting: w.subject, hello: w.hello, greeting_text: w.message, gift: w.code, gift_points: w.points, partner: row.partner, unsubscribe: unsubscribeUrl(row.email) }, appUrl(), null, o.address);
    return api<boolean>('greeting_queue', { run: row.run_id, email: row.email, subject: m.subject, html: m.html, text: m.text, unsubscribe: m.unsubscribe_url });
  } }, 15);
}

/** One email to everybody who agreed (0292): written by a person, approved by another. The database says when and to whom. */
async function promoMails(): Promise<unknown> {
  const due = await api<{ address: string; rows: Array<{ mail_id: string; email: string; name: string | null; subject: string; body: string; code: string | null; link: string }> }>('promo_mail_next', { limit: 15 });
  for (const r of due.rows) {
    const m = renderEmail('promo_mail', { ...r, unsubscribe: unsubscribeUrl(r.email) }, appUrl(), null, due.address);
    await api<boolean>('promo_mail_queue', { mail_id: r.mail_id, email: r.email, subject: m.subject, html: m.html, text: m.text, unsubscribe: m.unsubscribe_url });
  }
  return { queued: due.rows.length };
}
/** Booked calls: a reminder by email, and a To do ten minutes before. */
async function meetings(): Promise<unknown> {
  return { notices: await sendAll((await api<{ notices: Notice[] }>('meetings_due')).notices) };
}

async function outbox(): Promise<unknown> {
  const due = await api<Due>('outbox_due', { limit: 25 });
  if (!due.rows.length) return { sent: 0 };
  const ses = sesConfig(env);
  const senders: Senders = ses ? { ses: sesSender(ses) } : {};
  // no provider configured (local runs, before the owner's email step): leave the queue as it is
  if (!senders.ses) return { held: due.rows.length };
  const now = Date.now();
  // rows are sent in groups by sender: Ajar's own, each store's name for its renters' emails, and the invitations' own address
  type Row = OutboxRow & { fromName?: string | null; fromAddress?: string | null; invite?: RentalInvite | null };
  const groups = new Map<string, Row[]>();
  for (const r of due.rows as Row[]) { const k = `${(r.fromName ?? due.from_name).replace(/[<>"]/g, '')} <${r.fromAddress ?? due.from_address}>`; groups.set(k, [...(groups.get(k) ?? []), r]); }
  const outcomes: Awaited<ReturnType<typeof runOutbox>> = [];
  const send = async (rows: Row[], from: string, by: Senders) => { outcomes.push(...(await runOutbox(rows, from, by, {
    now, suppressed: new Set(due.suppressed), sesUsedToday: due.ses_today + outcomes.filter((o) => o.status === 'sent').length, sesDailyCap: due.ses_cap, sesEnabled: true,
    quiet: { from: 21, until: 8, offsetMinutes: torontoOffsetMinutes() }, batch: 25
  }))); };
  for (const [from, rows] of groups) {
    await send(rows.filter((r) => !r.invite), from, senders);
    // an email with a calendar invite goes by itself: the file belongs to this one email. A file that cannot be made never holds the email back
    for (const r of rows.filter((x) => x.invite)) {
      let file: ReturnType<typeof rentalInvite> | null = null;
      try { file = rentalInvite(r.invite!, from, r.to); } catch { console.error('a calendar invite could not be made'); }
      await send([r], from, file ? { ses: { send: (m) => senders.ses!.send({ ...m, attachments: [file] }) } } : senders);
    }
  }
  await api('outbox_result', { results: outcomes.map((o) => o.status === 'sent' ? { id: o.id, status: 'sent', provider: o.provider, message_id: o.messageId }
    : o.status === 'retry' ? { id: o.id, status: 'retry', error: o.error, delay_s: Math.round((o.retryAt - now) / 1000) }
    : o.status === 'failed' ? { id: o.id, status: 'failed', error: o.error } : o.status === 'suppressed' ? { id: o.id, status: 'suppressed' } : { id: o.id, status: 'later', delay_s: 300, error: `held: ${o.reason}` }) });
  return { sent: outcomes.filter((o) => o.status === 'sent').length };
}

async function upkeep(): Promise<unknown> {
  const r = await api<{ notices: Array<{ code: string; to: string[]; data: Record<string, unknown> }> }>('tick');
  for (const n of r.notices) await sendEmail(n.code, n.to, n.data);
  return { notices: r.notices.length };
}

/** IndexNow: the changed public pages, in one call. The key comes from the site's address (src/app/indexnow.txt). */
async function indexNow(): Promise<unknown> {
  const due = await api<{ rows: Array<{ id: number; path: string }> }>('indexnow_due');
  if (!due.rows.length) return { n: 0 };
  let outcome = 'not a public site';
  if (appUrl().startsWith('https://')) {
    let res: Response;
    try {
      res = await fetch(INDEXNOW_ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(8000),
        body: JSON.stringify(indexNowBody(appUrl(), indexNowKey(appUrl()), [...new Set(due.rows.map((r) => r.path))])) });
    } catch { throw new Error('IndexNow was not reached'); }
    // busy, down or refused: the pages stay on the list for the next run, and the failed job says so
    if (!res.ok) throw new Error(`IndexNow answered ${res.status}`);
    outcome = `sent ${res.status}`;
  }
  await api('indexnow_done', { ids: due.rows.map((r) => r.id), outcome });
  return { n: due.rows.length, outcome };
}

type Notices = { notices: Array<{ code: string; to: string[]; data: Record<string, unknown> }> };
// the pages a person writes in Admin: the only ones the sync may put on the refresh list (0130)
setWrittenPattern(/^\/(blog|pages)\/[a-z0-9][a-z0-9-]*$/);
/** The day's Search Console sync, when the database says it is due (connected, not done today). */
async function searchConsole(): Promise<unknown> {
  const mode = gscMode();
  if (mode === 'off') return { status: 'off' };
  const r = await runGscSyncNow(gscConfig(), { begin: () => api<Begin>('gsc_begin', { fake: mode === 'fake' }), finish: (p) => api('gsc_finish', p) }, gscFetch());
  if (r.status === 'error') throw new Error('search console sync');
  return r;
}
/** Offers that expired, rentals that close after the return window, pickup and return reminders. */
async function rentals(): Promise<unknown> {
  const r = await api<Notices>('tick_rentals');
  for (const n of r.notices) await sendEmail(n.code, n.to, n.data);
  // monthly check-in visits on long rentals and the lister step pipeline (0086)
  const [c, l] = [await api<Notices>('checkins_due'), await api<Notices>('lister_steps_due')];
  await sendAll([...c.notices, ...l.notices]);
  return { notices: r.notices.length + c.notices.length + l.notices.length };
}
/** Rentals that start soon and are not ready, people who wait at the door, checks nobody did, IDs not sent again (0201). */
async function rentalWatch(): Promise<unknown> {
  const { notices, ...open } = await api<Notices & Record<string, number>>('tick_watch');
  await sendAll(notices as unknown as Notices['notices']);
  return { notices: (notices as unknown as unknown[]).length, ...open };
}
/** Members: the daily or weekly summary of notices that waited, the birthday credit, next month's social plan. */
async function members(): Promise<unknown> {
  const [d, b, s] = [await api<Notices>('notify_digest_due'), await api<Notices>('birthday_credits'), await api<Notices & { created: number }>('social_generate')];
  await sendAll([...d.notices, ...b.notices, ...s.notices]);
  return { digests: d.notices.length, birthdays: b.notices.length, social: s.created };
}
/** Extensions: asks nobody answered lapse; accepted ones are charged to the card on file and the rental's last day moves. */
async function extensions(): Promise<unknown> {
  const d = await api<Notices & { charges: Array<{ id: string; number: string; party_id: string; amount_cents: number; currency: string; customer_id: string; method_id: string }> }>('extensions_due');
  await sendAll(d.notices);
  if (!paymentsReady()) return { lapsed: d.notices.length, held: true };
  for (const c of d.charges) {
    const x = await chargeCardOnFile(cardIn(c.currency), await payDb(), { reference: c.number, partyId: c.party_id, card: { customerId: c.customer_id, paymentMethodId: c.method_id },
      parts: [{ part: 'extension', openCents: c.amount_cents }], description: `Ajar rental extension ${c.number}`, chargeKey: `extension:${c.id}` });
    await sendAll((await api<Notices>('extension_result', x.ok ? { id: c.id, payment_id: x.paymentId } : { id: c.id, error: x.message })).notices);
  }
  return { lapsed: d.notices.length, charged: d.charges.length };
}
/** Money: receipts, deposit holds the morning of pickup, holds given back after a closed rental, payouts to listers. */
async function money(): Promise<unknown> {
  const m = await api<Notices & { holds: HoldDue[]; releases: Array<{ id: string; number: string; intent_id: string }>;
    instalments: Array<{ id: string; number: string; seq: number; party_id: string; amount_cents: number; currency: string; try: number; customer_id: string; method_id: string }> }>('tick_money');
  for (const n of m.notices) await sendEmail(n.code, n.to, n.data);
  await sendAll((await api<Notices>('tip_notices')).notices);
  await sendAll((await api<Notices>('gift_cards_due')).notices);
  await api('referrals_due');
  // payouts due become Admin To dos even while cards are off (they are sent by e-Transfer either way)
  if (!paymentsReady()) { const d = await payDb(); await sendAirwallexPayouts(d); await queueManualPayouts(d); return { held: true }; }
  const { adapter } = payments(); const db = await payDb();
  // the key of each charge or hold is the try the database counted: a run that stopped half way repeats the same key and takes
  // nothing twice, and a new try after a decline asks the bank again
  for (const h of m.holds) await placeHold(h);
  // monthly payments (YP-31) due today on the card the renter paid with; the database records each answer and decides
  // when Finance takes over
  for (const i of m.instalments) {
    const x = await chargeCardOnFile(cardIn(i.currency), db, { reference: i.number, partyId: i.party_id, card: { customerId: i.customer_id, paymentMethodId: i.method_id },
      parts: [{ part: `instalment ${i.seq}`, openCents: i.amount_cents }], description: `Ajar rental ${i.number}, payment ${i.seq}`, chargeKey: `instalment:${i.id}:${i.try}` });
    await sendAll((await api<Notices>('instalment_result', x.ok ? { id: i.id, payment_id: x.paymentId } : { id: i.id, error: x.message })).notices);
  }
  const kept: string[] = []; // a hold that did not go back is tried again at the next tick, and the run says so
  for (const x of m.releases) { try { await giveBack(x.id, x.intent_id); } catch { kept.push(x.id); } }
  // after the releases, so a hold that goes back is not taken again first
  // (one that breaks never stops the payouts below: the run is marked failed at the end)
  const renewed = await renewHolds().then(async (n) => { await dropHolds(); return n; }).catch((e: unknown) => { console.error(`holds were not renewed: ${e instanceof Error ? e.name : 'error'}`); return null; });
  // owner rule 2026-11-24: no card processor runs payouts, so every payout due becomes an Admin To do (send the e-Transfer, mark it
  // done: kit sql/manual-payout.sql.tmpl); the fake processor (tests) still pays out by itself
  // approved payouts to a lister's verified bank account go through Airwallex (REQ-088); the rest wait for the manual To do
  await sendAirwallexPayouts(db);
  const run = await runPayouts(adapter, db, { limit: 20 });
  if (adapter.name !== 'fake') await queueManualPayouts(db);
  const sent = await api<{ notices: Array<{ code: string; to: string[]; data: Record<string, unknown> }> }>('payout_notices');
  for (const n of sent.notices) await sendEmail(n.code, n.to, n.data);
  if (run.failed) throw new Error('payouts');
  if (renewed === null) throw new Error('holds');
  if (kept.length) throw new Error(`${kept.length} deposit holds did not go back: ${kept.slice(0, 5).join(', ')}`);
  return { holds: m.holds.length, renewed, releases: m.releases.length, instalments: m.instalments.length, payouts: run.sent };
}
/** Approved refunds (within the Finance limit, approved by a second Admin, or given by the cancellation rules) go to the
 *  payment provider here, each once; the provider's answer is recorded and the renter is emailed. */
async function refunds(): Promise<unknown> {
  if (!paymentsReady()) return { held: true };
  const due = await api<Array<{ id: string; amount_cents: number; intent_id: string | null; charge_id: string | null; reference: string; key: string }>>('refunds_due');
  const { adapter } = payments(); const db = await payDb();
  let sent = 0, missed = 0;
  for (const r of due) {
    try {
      const f = await adapter.refund({ paymentIntentId: r.intent_id, chargeId: r.charge_id, amountCents: r.amount_cents, idempotencyKey: r.key, metadata: { reference: r.reference, refund_ask: r.id } });
      await db.rpc('refund_event', { p: { refund_id: f.id, status: f.status, amount: f.amountCents, intent_id: r.intent_id, charge_id: r.charge_id, failure_reason: f.failureReason } });
      const x = await api<{ notice?: { code: string; to: string[]; data: Record<string, unknown> } }>('refund_result', { id: r.id, ok: f.status !== 'failed', refund_id: f.id, error: f.failureReason ?? null });
      if (x.notice) await sendEmail(x.notice.code, x.notice.to, x.notice.data);
      sent += f.status === 'failed' ? 0 : 1;
    } catch (e) { await api('refund_result', { id: r.id, retry: true, error: e instanceof Error ? e.message.slice(0, 200) : 'not reached' }); missed++; }
  }
  if (missed) throw new Error(`${missed} refunds did not reach the bank`);
  return { sent };
}
/** Urgent texts go out on the shared line through the hub, which keeps quiet hours and STOP for every business. Without
 *  the hub they wait, and after a day they are dropped (the email always went). */
async function texts(): Promise<unknown> {
  if (!hubConfigured()) return { held: true };
  const due = await api<Array<{ id: string; to: string; body: string; code: string }>>('text_due');
  if (!due.length) return { sent: 0 };
  const outcomes: Array<{ id: string; status: string; error?: string }> = [];
  for (const t of due) {
    try {
      const r = await hubPost<{ id?: string; refused?: string }>('/internal/v1/comms/text', { to: t.to, body: t.body, kind: 'transactional', idempotency_key: `ajar:${t.id}` }, 4000);
      outcomes.push(r?.id ? { id: t.id, status: 'sent' } : { id: t.id, status: r?.refused && r.refused !== 'quiet_hours' ? 'failed' : 'retry', error: r?.refused ?? 'no answer' });
    } catch (e) {
      // 409: the hub keeps this text back (night, STOP, too late). The email of the same notice went, so nobody is told their number is wrong.
      const m = e instanceof Error ? e.message.slice(0, 120) : 'hub not reached';
      outcomes.push({ id: t.id, status: m === 'hub 409' ? 'held' : /^hub (400|403|422)$/.test(m) ? 'failed' : 'retry', error: m });
    }
  }
  await api('text_result', { outcomes });
  if (outcomes.every((o) => o.status !== 'sent' && o.status !== 'held' && o.error !== 'quiet_hours')) throw new Error(`no text went out: ${outcomes[0]!.error ?? 'no reason'}`);
  return { sent: outcomes.filter((o) => o.status === 'sent').length };
}
/** Signed rental terms: the PDF with its certificate is made after the signature (nobody waits for it), then both sides are told. */
async function signedCopies(): Promise<unknown> {
  const db = await esign();
  const r = await runPdfJobs(db, { signed_copy: signedCopyHandler(db, documents(), { verifyUrl: `${appUrl()}/terms` }) });
  const n = await api<Notices>('signed_notices');
  await sendAll(n.notices);
  if (r.failed) throw new Error('signed copies');
  return { done: r.done, notices: n.notices.length };
}
/** Card disputes (Finance is told at once), expired holds on dates, pages whose publish time came, the morning digest. */
async function upkeepR2(): Promise<unknown> {
  const d = await api<Notices>('dispute_notices'); await sendAll(d.notices);
  const h = await api<{ released: number }>('tick_holds');
  const c = await api<{ queued: number }>('tick_content');
  const g = await api<Notices>('digest_due'); await sendAll(g.notices);
  // the evening and the weekly summary of each staff role (0294), when a switch is on
  const e = await api<Notices>('staff_digests_due'); await sendAll(e.notices);
  return { disputes: d.notices.length, holds: h.released, content: c.queued, digests: g.notices.length + e.notices.length };
}
/** Trust and safety upkeep (R3): saved-listing alerts, privacy requests close to their due date, and the jobs that
 *  join it (handovers, late returns, claims, reviews). */
async function trust(): Promise<unknown> {
  const r = await api<Notices>('tick_trust'); await sendAll(r.notices);
  // ID images past the keeping period are deleted for good; the check keeps its decision and the date they went
  const due = await api<Array<{ id: string; keys: string[] }>>('id_purge_due');
  const done: string[] = []; let stuck = 0;
  for (const c of due) { try { for (const k of c.keys) await storage().delete(k); done.push(c.id); } catch { stuck++; /* the next run tries again */ } }
  const p = done.length ? await api<{ purged: number }>('id_purged', { ids: done }) : { purged: 0 };
  // pictures of a bug report that was never sent: the file first, then its row
  const gone: string[] = [];
  for (const k of await api<string[]>('bug_shots_due')) { try { await storage().delete(k); gone.push(k); } catch { stuck++; /* the next run tries again */ } }
  if (gone.length) await api('bug_shots_gone', { keys: gone });
  // a lister's document that was taken back, or whose account is gone: the file first, then its row
  const papers: string[] = [];
  for (const k of await api<string[]>('lister_document_purge')) { try { await storage().delete(k); papers.push(k); } catch { stuck++; /* the next run tries again */ } }
  if (papers.length) await api('lister_document_purge', { done: papers });
  if (stuck) throw new Error(`${stuck} old pictures could not be removed`);
  return { notices: r.notices.length, ids_removed: p.purged, bug_pictures_removed: gone.length, papers_removed: papers.length };
}
/** Sponsored listings: receipts for top-ups and featured placements, features that ended, promotions out of money. */
async function sponsored(): Promise<unknown> {
  const r = await api<Notices>('tick_sponsored'); await sendAll(r.notices);
  return { notices: r.notices.length };
}
/** Sales (YP-36): receipts and new-sale emails, handover nudges, return windows that closed, returns nobody confirmed. */
async function market(): Promise<unknown> {
  const r = await api<Notices>('tick_market'); await sendAll(r.notices);
  return { notices: r.notices.length };
}
/** Monthly plans (a store on its own domain, lister plans): end what is due to end, renew the rest from the card on
 *  file (the kit payments), each once a day at most; a failed renewal leaves the plan working for the grace days. */
async function plans(): Promise<unknown> {
  const r = await api<Notices & { due: Array<{ id: string; account_id: string; product: string; amount_cents: number; period_end: string; try: number; customer_id: string | null; method_id: string | null }> }>('plans_due');
  await sendAll(r.notices);
  let renewed = 0;
  for (const d of r.due) {
    let res: { ok: boolean; paymentId?: string; message?: string } = { ok: false, message: 'There is no card on file.' };
    if (d.customer_id && d.method_id && paymentsReady()) {
      const x = await chargeCardOnFile(payments().adapter, await payDb(), { reference: `PLAN-${d.id.slice(0, 8)}-${new Date().toISOString().slice(0, 7)}`, partyId: d.account_id, card: { customerId: d.customer_id, paymentMethodId: d.method_id },
        parts: [{ part: 'plan', openCents: d.amount_cents }], description: 'Monthly plan', chargeKey: `plan:${d.id}:${d.period_end}:${d.try}` });
      res = x.ok ? { ok: true, paymentId: x.paymentId } : { ok: false, message: x.message };
    } else if (!paymentsReady()) continue;
    const out = await api<{ notice: Notices['notices'][number] | null }>('plan_renewed', { id: d.id, ok: res.ok, payment_id: res.paymentId ?? null, error: res.message ?? null });
    if (out.notice) await sendEmail(out.notice.code, out.notice.to, out.notice.data);
    renewed += res.ok ? 1 : 0;
  }
  return { ended: r.notices.length, renewed };
}
/** Own domains of stores: the DNS has the TXT record _ajar-verify.<domain> with the store's token. */
async function storeDomains(): Promise<unknown> {
  const due = await api<Array<{ account_id: string; domain: string; token: string }>>('store_domains_due');
  const { resolveTxt } = await import('node:dns/promises');
  let ok = 0;
  for (const d of due) {
    const txt = await resolveTxt(`_ajar-verify.${d.domain}`).catch(() => [] as string[][]);
    const found = txt.some((parts) => parts.join('').trim() === d.token);
    const r = await api<{ notice: Notices['notices'][number] | null }>('store_domain_result', { account_id: d.account_id, domain: d.domain, ok: found });
    if (r.notice) await sendEmail(r.notice.code, r.notice.to, r.notice.data);
    ok += found ? 1 : 0;
  }
  return { checked: due.length, verified: ok };
}
/** The day's exchange rates (YP-35), once a day when due. A failed fetch still saves nothing and lets the database
 *  check how old the rates are, so Finance hears when a currency has gone days without one. */
async function rates(): Promise<unknown> {
  const due = await api<{ due: boolean; base: string; currencies: string[] }>('fx_due');
  let got: Record<string, number> = {}; let failed = false;
  if (due.due) { try { got = await fetchRates(due.base, due.currencies); } catch { failed = true; } }
  const r = await api<Notices & { saved: number }>('fx_save', { rates: got });
  await sendAll(r.notices);
  if (failed) throw new Error('the exchange rates were not read');
  return { saved: r.saved };
}
/** The ledger: every money event since the last run is posted as a balanced journal entry (each once, whatever runs
 *  twice), and on the 1st Finance gets last month's statement. Accounting lives in Ajar; nothing leaves the server. */
async function ledger(): Promise<unknown> {
  const r = await api<Notices & { posted: number; failed: number }>('ledger_sweep', { limit: 500 });
  await sendAll(r.notices);
  return { posted: r.posted, failed: r.failed };
}
/** Money work that waits for a day: an e-Transfer that was reported and is not here, an invoice that is late, last month's lister statements
 *  (off until Settings says so) and the monthly look at the expenses. */
async function books(): Promise<unknown> {
  const r = await api<Notices>('tick_books');
  await sendAll(r.notices);
  return { emails: r.notices.length };
}
async function health(): Promise<unknown> {
  const r = await api<Notices & { problems: number }>('tick_health');
  for (const n of r.notices) await sendEmail(n.code, n.to, n.data);
  return { problems: r.problems };
}

/** Phone alerts waiting in the queue, a batch a minute. Without a sender configured the queue waits. */
async function push(): Promise<unknown> {
  const sender = pushSender();
  if (!sender) return { held: true };
  const due = await api<{ rows: Array<FcmDue & { id: number }> }>('push_due', { limit: 50 });
  const results = [];
  for (const d of due.rows) results.push({ id: d.id, ...(await sender.send(d)) });
  if (results.length) await api('push_result', { results });
  // Apple or Firebase refuses our keys: the failed job tells the Admins, until an alert goes through
  const why = phoneAlertsRefused();
  if (why) throw new Error(why);
  return { sent: results.filter((r) => r.outcome === 'sent').length, via: sender.name };
}

// Listing photo renders (0084, kit photos): only with an image model key; at most 4 a minute, the daily cap in the
// database; the real photo stays until a render passes the gate.
async function photoRenders() {
  const providers = renderProviders();
  if (!providers.length) return { claimed: 0 };
  const st = storage();
  return runPhotoRenders(await repo(), { get: async (k) => (await st.get(k))?.body ?? null, put: (k, b, t) => st.put(k, b, t) }, providers,
    { limit: 4, minSide: 600, keyOf: (j, ext) => `listing/render/${j.id}.${ext}` });
}

/** REQ-105: a request nobody answered goes on to a similar item nearby (the database picks it and keeps the wait). */
async function chase(): Promise<unknown> {
  const r = await api<Notices & { passed: number; none_left: number }>('item_ask_chase');
  await sendAll(r.notices);
  return { passed: r.passed, none_left: r.none_left };
}
/** REQ-051: a claimed business hears, at most once a day, that somebody looked or started a request: never who. */
async function interest(): Promise<unknown> {
  const r = await api<Notices>('lead_interest_due');
  await sendAll(r.notices);
  return { sent: r.notices.length };
}
/** REQ-105: one place's rental businesses from OpenStreetMap when the import is on (Admin setting sourcing_on), then the
 *  free account emails: they stay held while sourced_claim_email_on is off (owner decision Dec 18), so nothing is sent. Five in each
 *  run of ten minutes: 200 a day are spread over the office hours. */
async function sourcing(): Promise<unknown> {
  const due = await api<{ place_id: string; lat: number; lng: number; radius_m: number } | null>('source_region_due');
  let imported: unknown = null;
  if (due) {
    try { imported = await api('source_import', { place_id: due.place_id, source: 'osm', data: await fetchRentalBusinesses(Number(due.lat), Number(due.lng), due.radius_m) }); }
    catch (e) { await api('source_region_failed', { place_id: due.place_id, error: e instanceof Error ? e.message.slice(0, 300) : 'not reached' }); imported = { failed: due.place_id }; }
  }
  const rel = await api<Notices & { held: number }>('source_claim_release', { limit: 5 });
  await sendAll(rel.notices);
  return { imported, released: rel.notices.length, held: rel.held };
}

/** Admin, Setup: the steps this server's own keys already prove are ticked, and open again if a key goes away. */
async function ownerSteps() {
  const has = (...k: string[]) => k.every((x) => !!env(x));
  return api('owner_steps_seen', { state: { airwallex: has('AIRWALLEX_CLIENT_ID', 'AIRWALLEX_API_KEY', 'AIRWALLEX_WEBHOOK_SECRET'), turnstile: has('TURNSTILE_SECRET', 'NEXT_PUBLIC_TURNSTILE_SITE_KEY'), firebase: has('FCM_SERVICE_ACCOUNT') } });
}

/** Nobody waits without an answer (0229): a chat with no answer for hours is told again, and an ID that waits. An email about a moment that has
 *  passed stops before the outbox sends it. */
async function waits(): Promise<unknown> {
  const l = await api<{ late: number }>('mail_late'), c = await api<Notices & { alerted: number }>('chat_hold_due'), i = await api<{ chased: number }>('id_chase');
  await sendAll(c.notices);
  return { late: l.late, alerted: c.alerted, chased: i.chased };
}

const JOB_LIST: Job[] = [
  { name: 'upkeep', every: 1, run: upkeep },
  // before the outbox, every minute of every day: a greeting still held from an earlier day is stopped here, never sent late
  { name: 'greetings', every: 1, run: greetings },
  { name: 'promo_mails', every: 1, run: promoMails },
  { name: 'meetings', every: 1, run: meetings },
  { name: 'waits', every: 1, run: waits },
  { name: 'outbox', every: 1, run: outbox },
  { name: 'page_watch', every: 1440, run: watchPayPage },
  { name: 'notes', every: 60, run: () => runNotes() },
  { name: 'lens', every: 60, run: async () => { await (await repo()).rpc('lens_housekeeping', {}, { schema: 'app', context: { lens: 'housekeeping' } }); } },
  // the Live map keeps a visit 8 days (0147)
  { name: 'live_map', every: 60, run: async () => (await repo()).rpc('visit_live_purge', {}, { schema: 'app', context: { job: 'live_map' } }) },
  { name: 'indexnow', every: 1, run: indexNow },
  { name: 'push', every: 1, run: push },
  { name: 'glance', every: 1, run: runGlance },
  { name: 'rentals', every: 5, run: rentals },
  { name: 'lead_interest', every: 30, run: interest },
  { name: 'money', every: 5, run: money },
  { name: 'etransfers', every: 1, run: matchEtransfers },
  { name: 'rental_watch', every: 1, run: rentalWatch },
  { name: 'chat_auto_close', every: 5, run: async () => (await repo()).rpc('job_chat_auto_close', {}, { schema: 'app', context: { job: 'chat_auto_close' } }) },
  { name: 'signals', every: 5, run: () => api('tick_signals') },
  { name: 'search_console', every: 30, run: searchConsole },
  // before health: a list that stopped, or came back, is told in the same run (0149)
  { name: 'cars_feed', every: 5, run: saveCars },
  { name: 'boook_feed', every: 5, run: readBoook },
  { name: 'health', every: 5, run: health },
  { name: 'owner_steps', every: 15, run: ownerSteps },
  { name: 'refunds', every: 1, run: refunds },
  { name: 'texts', every: 1, run: texts },
  { name: 'signed_copies', every: 1, run: signedCopies },
  { name: 'upkeep_r2', every: 5, run: upkeepR2 },
  { name: 'sponsored', every: 1, run: sponsored },
  { name: 'plans', every: 5, run: plans },
  { name: 'store_domains', every: 5, run: storeDomains },
  { name: 'trust', every: 5, run: trust },
  { name: 'rates', every: 60, run: rates },
  { name: 'market', every: 1, run: market },
  { name: 'extensions', every: 1, run: extensions },
  { name: 'members', every: 15, run: members },
  { name: 'ledger', every: 1, run: ledger },
  { name: 'books', every: 5, run: books },
  { name: 'ical', every: 5, run: ical },
  { name: 'photo_renders', every: 1, run: photoRenders },
  // ported from carmacars release 50 (0088): crash To dos with no report for 24 hours close; the Admins' daily email from 07:00
  { name: 'crash_sweep', every: 60, run: () => api('crash_todos_sweep') },
  { name: 'admin_digest', every: 15, run: () => sendAdminDigests() },
  // REQ-108 (0110): a message with no reply in 10 minutes opens one To do
  { name: 'reply_watch', every: 1, run: async () => (await repo()).rpc('reply_watch', {}, { schema: 'app', context: { job: 'reply_watch' } }) },
  { name: 'lead_follow', every: 1, run: leadFollow },
  { name: 'notice_moments', every: 1, run: () => notices('notice_moments') },
  { name: 'notice_rounds', every: 15, run: () => notices('notice_rounds') },
  // reminders to listers (each has its own switch, off until an Admin turns it on) and the next steps with suppliers (0293)
  { name: 'people', every: 60, run: () => notices('people_rounds') },
  { name: 'lead_chase', every: 1, run: chase },
  { name: 'cars_send', every: 5, run: sendCars },
  { name: 'shop_claims', every: 5, run: claimsDue },
  { name: 'sign_copies', every: 1, run: () => signDocs.copies() },
  { name: 'sign_files', every: 60, run: () => signDocs.clearFiles() },
  { name: 'sign_check', every: 1440, run: () => signDocs.check() },
  // who has not signed yet hears it again, once a day in the morning: the database keeps the hour (0299)
  { name: 'sign_chase', every: 15, run: () => signDocs.chase() },
  { name: 'sourcing', every: 10, run: sourcing },
  // a kind renters can pick always has something, or Support hears (REQ-053)
  { name: 'pick_kinds', every: 60, run: async () => (await repo()).rpc('pick_watch', {}, { schema: 'app', context: { job: 'pick_kinds' } }) },
  // pages of staff that opened slowly yesterday (0289): one To do for Admin at most
  { name: 'slow_pages', every: 60, run: async () => (await repo()).rpc('slow_pages_tick', {}, { schema: 'app', context: { job: 'slow_pages' } }) }
];
// what each job did in its last run, for Site health: "it ran" and "it did something" are two things (0229)
const did = new Map<string, number>();
export const JOBS: Job[] = JOB_LIST.map((j) => ({ ...j, run: async (now) => { did.delete(j.name); const v = await j.run(now); did.set(j.name, didOf(v)); return v; } }));

/** The Admin's daily email (kit sql/admin-email-quiet.sql.tmpl): one per Admin with lines waiting, from 07:00 Toronto,
 *  rendered in the Ajar theme (template admin_digest, which the gate always lets through). */
export async function sendAdminDigests(): Promise<number> {
  const due = await api<Array<{ staff_id: string; email: string; name: string; lines: DigestLine[] }>>('admin_digest_due');
  for (const d of due) {
    const m = adminDigest(d.lines, `${appUrl()}/admin`);
    // queued directly (not through sendEmail, which swallows a failure): the lines are marked sent only once the email is queued
    const r = renderEmail('admin_digest', { first: d.name.split(' ')[0], items: m.items, count: m.items.reduce((t, i) => t + 1 + i.more, 0) }, appUrl());
    await api('notify', { rows: [{ to: d.email, subject: r.subject, html: r.html, text: r.text, category: r.category, code: 'admin_digest' }] });
    await api('admin_digest_sent', { staff_id: d.staff_id, ids: m.ids });
  }
  return due.length;
}
/** Runs the jobs that are due (all of them when asked, for tests and the first run after a deploy) and reports each outcome. */
export async function runTick(now = new Date(), all = false) {
  // self-healing (0088): each result is reported, a job a fix asked for runs again once, then the engine runs
  const out = await tickWithHeal(all ? JOBS.map((j) => ({ ...j, every: 1 })) : JOBS, {
    // the names of every job come first: a failed job that was taken out of the plan is forgotten (0279)
    report: (r, plan) => api<string[]>('heal_tick_report', { jobs: [{ plan }, ...r.map((x) => ({ name: x.name, ok: x.ok, error: x.error }))] }),
    heal: () => api('job_heal')
  }, now, torontoOffsetMinutes(now), 'ajar', JOBS);
  await api('job_report', { jobs: out.map((j) => ({ name: j.name, ok: j.ok, error: j.error, did: did.get(j.name) ?? 0 })) }).catch(() => undefined);
  return out;
}
