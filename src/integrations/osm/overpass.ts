import 'server-only';
import { overpassError, overpassQuery, plainSites } from './query';

// REQ-105: rental businesses around one place from OpenStreetMap (Overpass API, open data, ODbL: attribution on the
// public section). Names, tags and positions only: photos are never copied. 40 seconds and 5 MB at most per server.
// Public servers that allow a business site, tried in turn: each is often too busy to answer.
const ENDPOINTS = ['https://ovp.dresel.systems/api-na/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass-api.de/api/interpreter'];
export async function fetchRentalBusinesses(lat: number, lng: number, radiusM: number): Promise<unknown> {
  const errors: string[] = [];
  for (const url of ENDPOINTS) {
    try { return await ask(url, lat, lng, radiusM); } catch (e) { errors.push(`${new URL(url).host}: ${e instanceof Error ? e.message.slice(0, 65) : 'no answer'}`); }
  }
  throw new Error(errors.join('; '));
}
async function ask(url: string, lat: number, lng: number, radiusM: number): Promise<unknown> {
  const res = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(40_000), headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json', 'user-agent': 'AjarRentalDirectory/1.0 (+https://ajar.rent)' },
    body: new URLSearchParams({ data: overpassQuery(lat, lng, radiusM) }) });
  const text = (await res.text()).slice(0, 5_000_000);
  if (!res.ok) throw new Error(`${res.status} ${overpassError(text)}`);
  let body: { remark?: unknown; elements?: unknown };
  try { body = JSON.parse(text) as typeof body; } catch { throw new Error(overpassError(text)); }
  // a query that ran out of time or memory still answers 200, with a remark and no or part of the elements
  if (typeof body.remark === 'string' && /runtime error|timed out|out of memory/i.test(body.remark)) throw new Error(body.remark);
  if (!Array.isArray(body.elements)) throw new Error('no elements');
  return { ...body, elements: plainSites(body.elements) };
}
