import 'server-only';
import { overpassQuery } from './query';

// REQ-105: rental businesses around one place from OpenStreetMap (Overpass API, open data, ODbL: attribution on the
// public section). Names, tags and positions only: photos are never copied. 60 seconds and 5 MB at most.
const ENDPOINT = 'https://overpass-api.de/api/interpreter';
export async function fetchRentalBusinesses(lat: number, lng: number, radiusM: number): Promise<unknown> {
  const res = await fetch(ENDPOINT, { method: 'POST', signal: AbortSignal.timeout(60_000), headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'ajar.rent rental directory' },
    body: new URLSearchParams({ data: overpassQuery(lat, lng, radiusM) }) });
  if (!res.ok) throw new Error(`Overpass answered ${res.status}`);
  const text = (await res.text()).slice(0, 5_000_000);
  const body = JSON.parse(text) as { remark?: unknown };
  // a query that ran out of time or memory still answers 200, with a remark and no or part of the elements
  if (typeof body.remark === 'string' && /runtime error|timed out|out of memory/i.test(body.remark)) throw new Error(`Overpass: ${body.remark.slice(0, 200)}`);
  return body;
}
