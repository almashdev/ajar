import 'server-only';
import { lookup } from 'node:dns';
import { request } from 'node:https';
import type { LookupFunction } from 'node:net';
import { publicAddress, publicUrl } from '@/lib/public-address';

// Reading an address a member typed (a calendar link): https on its usual port, never this server's own network. The name is
// checked at the moment of the connection (the address that was checked is the one that is used, so a name cannot answer
// twice), each redirect is checked like the first address, and a long answer is cut off while it arrives.
const MAX = 1_000_000, HOPS = 3, WAIT = 10_000;
const guarded: LookupFunction = (host, o, cb) => lookup(host, { ...o, all: true }, (err, list) => {
  if (err) return cb(err, '', 0);
  const ok = list.filter((a) => publicAddress(a.address));
  if (!ok.length || ok.length < list.length) return cb(new Error('This address cannot be read.'), '', 0);
  if (o.all) (cb as unknown as (e: null, l: typeof ok) => void)(null, ok); else cb(null, ok[0]!.address, ok[0]!.family);
});
interface Answer { status: number; location?: string; text: string }
const get = (u: URL, accept: string, signal: AbortSignal) => new Promise<Answer>((done, fail) => {
  const req = request(u, { headers: { accept }, lookup: guarded, signal }, (res) => {
    const parts: Buffer[] = []; let size = 0;
    const end = () => done({ status: res.statusCode ?? 0, location: res.headers.location, text: Buffer.concat(parts).subarray(0, MAX).toString('utf8') });
    res.on('data', (c: Buffer) => { parts.push(c); size += c.length; if (size >= MAX) { end(); res.destroy(); } });
    res.on('end', end); res.on('error', fail);
  });
  req.on('error', fail); req.end();
});
export async function readPublicText(address: string, accept: string): Promise<string> {
  const signal = AbortSignal.timeout(WAIT);
  let u = publicUrl(address);
  for (let hop = 0; u && hop <= HOPS; hop++) {
    const r = await get(u, accept, signal);
    if (r.status >= 300 && r.status < 400 && r.location) { u = publicUrl(new URL(r.location, u).href); continue; }
    if (r.status < 200 || r.status > 299) throw new Error(`The other site answered ${r.status}.`);
    return r.text;
  }
  throw new Error('This address cannot be read.');
}
