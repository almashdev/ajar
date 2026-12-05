import { sigV4, sha256Hex } from '../email/ses.ts';
import { imageSniff, isPdf } from '../security/file-sniff.ts';

// Object storage over the S3 API (Cloudflare R2, Backblaze B2 and AWS S3 all speak it), signed with SigV4 through fetch.
// Private by default: files are served through the app after a permission check, or by a short signed link from the app.
export interface StoreConfig { endpoint: string; bucket: string; accessKeyId: string; secretAccessKey: string; region?: string }
export interface Store {
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<{ body: Uint8Array; contentType: string } | null>;
  delete(key: string): Promise<void>;
}

/** Keys are plain paths: no dots segments, no leading slash, no backslash. Throws on anything else. */
export function safeKey(k: string): string {
  if (!k || k.startsWith('/') || k.includes('\\') || k.split('/').some((s) => s === '' || s === '.' || s === '..') || k.length > 400) throw new Error(`unsafe storage key: ${k.slice(0, 80)}`);
  return k;
}

export function s3Store(c: StoreConfig, fetcher: typeof fetch = fetch): Store {
  const url = (k: string) => `${c.endpoint.replace(/\/$/, '')}/${c.bucket}/${safeKey(k).split('/').map(encodeURIComponent).join('/')}`;
  const signed = async (method: string, k: string, body?: Uint8Array, contentType?: string) => {
    const u = url(k);
    const payload = body ? await sha256Hex(body as Uint8Array<ArrayBuffer>) : await sha256Hex('');
    const h = await sigV4({ method, url: u, region: c.region ?? 'auto', service: 's3', accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey, headers: { 'x-amz-content-sha256': payload, ...(contentType ? { 'content-type': contentType } : {}) } });
    return fetcher(u, { method, headers: h, body: body as BodyInit | undefined });
  };
  return {
    async put(k, body, contentType) { const r = await signed('PUT', k, body, contentType); if (!r.ok) throw new Error(`storage put answered ${r.status}`); },
    async get(k) { const r = await signed('GET', k); if (r.status === 404) return null; if (!r.ok) throw new Error(`storage get answered ${r.status}`); return { body: new Uint8Array(await r.arrayBuffer()), contentType: r.headers.get('content-type') ?? 'application/octet-stream' }; },
    async delete(k) { const r = await signed('DELETE', k); if (!r.ok && r.status !== 404) throw new Error(`storage delete answered ${r.status}`); }
  };
}

export class MemoryStore implements Store {
  files = new Map<string, { body: Uint8Array; contentType: string }>();
  async put(k: string, body: Uint8Array, contentType: string) { this.files.set(safeKey(k), { body, contentType }); }
  async get(k: string) { return this.files.get(safeKey(k)) ?? null; }
  async delete(k: string) { this.files.delete(safeKey(k)); }
}

/** Check the bytes really are what the name says before storing (a script named .png is refused). Images and PDFs only. */
export async function putChecked(store: Store, key: string, body: Uint8Array, claimedType: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const img = imageSniff(body);
  const mime = img.png ? 'image/png' : img.jpg ? 'image/jpeg' : isPdf(body) ? 'application/pdf' : null;
  if (!mime) return { ok: false, message: 'That file type is not accepted. Use a PNG, JPG or PDF.' };
  if (claimedType && claimedType !== mime) return { ok: false, message: 'The file does not match its type.' };
  await store.put(key, body, mime);
  return { ok: true };
}
