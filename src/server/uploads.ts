import 'server-only';
import { createHash } from 'node:crypto';
import { storeOnce, uploadKey } from '@almash/kit/uploads/server';
import { Refusal, repo, said } from '@/lib/db/repo';
import { storage } from '@/integrations/storage';

// Files that a browser or a phone sends behind the person (kit uploads, 0192): one request a file, with a key made on the
// device. The same key gives the first answer again and stores nothing twice. A request with no key works as before.
export { uploadKey };
type Row = Record<string, unknown>;

/** The first try of this key is still at work: 503, and the queue tries again by itself. */
export class UploadLater extends Error {}
const BUSY = 'We are still saving this one. Try again in a moment.';

/** Runs a save once for its key. `who` is the id of the person signed in, never a value of the request. */
export async function once<T extends Row>(who: string, place: string, key: string | null, run: () => Promise<T>): Promise<T> {
  const r = await storeOnce<T>(async <X,>(fn: string, args: Record<string, unknown>) => (await repo()).rpc<X>(fn, args), { owner: who, place, key }, run);
  if (!r.ok) throw new UploadLater(BUSY);
  return r.answer;
}

/** The file's own part of its storage key: the same for every try of one key, another one for every account. */
const nameOf = (who: string, place: string, key: string | null) =>
  key ? createHash('sha256').update(`${who}\n${place}\n${key}`).digest('hex').slice(0, 32) : crypto.randomUUID().replace(/-/g, '');

/** Stores one checked file and records it, once for its key. A record that refuses the file leaves no file behind. */
export async function addOnce<T extends Row>(o: { who: string; place: string; key: string | null; file: { bytes: Uint8Array; contentType: string }; at: (name: string) => string }, record: (key: string) => Promise<T>): Promise<T & { key: string }> {
  return once(o.who, o.place, o.key, async () => {
    const key = o.at(nameOf(o.who, o.place, o.key));
    const known = async () => !!o.key && (await (await repo()).rpc<boolean>('upload_known', { p_key: key }));
    // an earlier try was recorded and its answer was lost
    if (await known()) return { key } as T & { key: string };
    await storage().put(key, o.file.bytes, o.file.contentType);
    try { return { ...(await record(key)), key }; } catch (e) {
      if (!(await known().catch(() => true))) await storage().delete(key).catch(() => null);
      throw e;
    }
  });
}

/** True when the same request can go through later (the database or the store could not answer); false when a rule said no. */
export const later = (e: unknown): boolean => !(e instanceof Refusal) || !/^(P0|22|23|42)/.test(e.code ?? '');
/** The status of a failed save: a queue tries a 503 again by itself, and shows a 422 to the person. */
export const failed = (e: unknown, key: string | null, words: string): Response =>
  Response.json({ ok: false, message: e instanceof UploadLater ? e.message : said(e, words) }, { status: key && later(e) ? 503 : 422 });
