import 'server-only';
import { fetchFleet, FLEET_BASE } from '@almash/kit/fleet-source';
import { clearSharedReads, sharedRead } from '@almash/kit/src/db/repo.ts';
import { api } from '@/lib/db/repo';
import { appUrl, env } from '@/lib/env';
import { tidyCars, type Car } from '@/features/cars/pick';

const base = () => env('FLEET_BASE') ?? FLEET_BASE;
interface Read { cars: Car[]; count: number }
/** The list as CarmaCars.ca has it now, never from a cache: the cars the kit accepts and the number the list says it has. Throws when it was not read. */
async function fetchCars(): Promise<Read> {
  let count = 0, failed: string | null = 'not reached';
  const fetcher = (async (url: string) => {
    const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
    if (!r.ok) { failed = `the car list answered ${r.status}`; return r; }
    const j = (await r.json()) as { v?: number; count?: unknown; cars?: unknown[] };
    failed = j.v === 1 && Array.isArray(j.cars) ? null : 'the car list has an unknown shape';
    count = typeof j.count === 'number' ? j.count : j.cars?.length ?? 0;
    return Response.json(j);
  }) as unknown as typeof fetch;
  const cars = (await fetchFleet('ajar', { base: base(), fetcher })) as Car[];
  if (failed) throw new Error(failed);
  return { cars, count };
}
/** Every 5 minutes on the tick: the list is saved, and pages show a change at once. The database keeps the last good list. */
export async function saveCars(): Promise<unknown> {
  let read: Read;
  try { read = await fetchCars(); }
  catch (e) { return { unread: await api('feed_save', { home: 'cars', error: e instanceof Error ? e.message : 'not reached' }) }; }
  const r = await api<{ added?: number; changed?: number; hidden?: number }>('feed_save', { home: 'cars', items: read.cars, count: read.count });
  if (r.added || r.changed || r.hidden) clearSharedReads();
  return r;
}
/** Every CarmaCars.ca car, from the saved list. Before the first save (a new server, the tests) the list is read directly. */
export async function readCars(): Promise<Car[]> {
  const cars = await sharedRead<Car[]>('cars', async () => {
    const saved = await api<Car[]>('feed_cars').catch(() => []);
    if (saved.length) return saved;
    const now = (await fetchCars()).cars;
    if (!now.length) throw new Error('no cars'); // not kept: the next visitor asks again
    return now;
  }).catch(() => [] as Car[]);
  return tidyCars(cars, FLEET_BASE);
}

// A car a member posts here (0143, 0149): once they agree it goes to CarmaCars.ca with their contact details, and its state comes back.
export const carChannelOn = () => !!env('CARS_PARTNER_KEY');
const STATES = new Set(['received', 'in_review', 'live', 'closed']);
interface Due { send: Array<{ ref: string } & Record<string, unknown>>; check: string[] }
export async function sendCars(): Promise<unknown> {
  const key = env('CARS_PARTNER_KEY');
  if (!key) return { off: true };
  const call = async (query: string, body?: unknown): Promise<string> => {
    const r = await fetch(`${base()}/api/channel/v1/cars${query}`, { method: body ? 'POST' : 'GET', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10_000),
      headers: { authorization: `Bearer ${key}`, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    if (!body && r.status === 404) return 'closed';
    const j = (await r.json().catch(() => null)) as { ok?: boolean; data?: { status?: string } } | null, status = j?.data?.status;
    if (!r.ok || !j?.ok || !status || !STATES.has(status)) throw new Error(`answered ${r.status}`);
    return status;
  };
  const note = async (ref: string, ask: () => Promise<string>) => {
    try { await api('car_result', { ref, status: await ask() }); return 1; }
    catch (e) { await api('car_result', { ref, error: e instanceof Error ? e.message : 'not reached' }); return 0; }
  };
  const due = await api<Due>('cars_due');
  let sent = 0, checked = 0;
  for (const c of due.send) sent += await note(c.ref, () => call('', { ...c, url: `${appUrl()}/account/listings/${c.ref}` }));
  for (const ref of due.check) checked += await note(ref, () => call(`?ref=${encodeURIComponent(ref)}`));
  return { sent, checked, failed: due.send.length + due.check.length - sent - checked };
}
