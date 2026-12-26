import { dayRange, money, plural } from '../../lib/format.ts';

// The leads page (REQ-031), shared by the website and the phone app: every request for a lister's items, and every request
// a renter sent with each step of who was asked. The database (app.leads_mine) decides the states; these are the words.
export interface Ask { id: string; kind: 'ask' | 'request'; status: string; title: string; start_date: string; end_date: string; renter_first: string; message: string | null; created_at: string; request_id: string | null; can_answer: boolean; earn_cents: number | null; about: boolean; offer_start: string | null; offer_end: string | null }
export interface Step { id: string; status: string; hop: number; title: string; note: string | null; created_at: string; request_id: string | null; item_id: string | null; shop: string | null; joined: boolean; offer_cents: number | null; offer_start: string | null; offer_end: string | null; currency: string }
export interface Chain { chain_id: string; created_at: string; title: string; start_date: string; end_date: string; state: 'answered' | 'talking' | 'price' | 'stopped' | 'ended' | 'asking'; open: boolean; stopped: boolean; passing: boolean; price: { title: string; slug: string; cents: number; category_id: string | null; was_cents: number; currency: string } | null; steps: Step[] }
export interface Finish { item_id: string | null; listing_id: string | null; title: string; needs: string[] }
/** 0232: somebody looked for a while or left a request unsent. Nothing about who. */
export interface Interest { id: string; item: string; stage: 'unfinished' | 'look'; at: string }
export const INTEREST = { unfinished: 'Started a request, did not send it', look: 'Looked for a while' };
export interface LeadsRead { interest: Interest[]; business: { name: string; slug: string; claimed: boolean; items: number } | null; summary: { waiting: number; answered: number; missed: number; could_earn_cents: number; about: boolean; currency: string; minutes: number | null }; finish: Finish[]; to_me: Ask[]; from_me: Chain[] }

export const TO_ME: Record<string, string> = { waiting: 'Waiting for your answer', passed: 'Others were asked too, you can still say yes', talking: 'You answered, the renter decides', answered: 'You said yes', declined: 'You said no', taken: 'Taken by another lister', stopped: 'Closed by the renter' };
export const STEP: Record<string, string> = { waiting: 'Asked, waiting', passed: 'No answer yet', talking: 'Answered with a question or an offer', answered: 'Said yes', declined: 'Not available', taken: 'Closed, another one said yes', stopped: 'Closed' };
export const STATE: Record<Chain['state'], string> = { answered: 'You have a yes', talking: 'Your answer is needed', price: 'May we ask a dearer one?', stopped: 'Stopped by you', ended: 'No yes yet', asking: 'Asking for you' };
/** What a step says. A shop that has not joined cannot answer here, so the renter reads what really happens. */
export const stepWord = (s: Pick<Step, 'status' | 'joined'>) => (!s.joined && ['waiting', 'passed'].includes(s.status) ? 'Not on Ajar yet, our team contacts it' : STEP[s.status] ?? s.status);
export const minutesWord = (m: number | null) => (m === null ? 'No answers yet' : m < 60 ? plural(Math.max(m, 1), 'minute') : m < 2880 ? plural(Math.round(m / 60), 'hour') : plural(Math.round(m / 1440), 'day'));
export const earnWord = (cents: number | null, about: boolean, currency = 'CAD') => (cents === null ? null : `${about ? 'about ' : ''}${money(cents, currency)}`);
export const offerWord = (s: Pick<Step, 'offer_cents' | 'offer_start' | 'offer_end' | 'currency'>) => [s.offer_cents === null ? null : `${money(s.offer_cents, s.currency)} for all the days`, s.offer_start && s.offer_end ? dayRange(s.offer_start, s.offer_end) : null].filter(Boolean).join(', ');
/** Passing on: said in one line under the chain. */
export const nextLine = (c: Chain) => {
  // a shop that has not joined was never asked by us: only the people and shops of Ajar were
  const reached = c.steps.some((s) => s.joined);
  if (c.state === 'asking' && !reached) return `A person on our team contacts the shop for you.${c.passing && !c.stopped ? ' We also ask people on Ajar with a similar item nearby. The first yes wins.' : ''}`;
  if (c.state === 'asking' && c.passing && !c.stopped) return 'If nobody answers within the hour (we skip the night), we ask the next nearest one. The first yes wins.';
  if (c.state !== 'ended') return null;
  return reached ? 'There is nobody else on Ajar nearby to ask, so our team contacts rental shops for you. The ones we asked can still say yes.' : 'A person on our team contacts the shop for you.';
};
