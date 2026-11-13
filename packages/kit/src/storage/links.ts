// HMAC-signed links for the app's own file route (for instance /api/files/<key>), the equivalent of a presigned URL
// when files are served through the app: method, key, expiry, download name and (for uploads) the content type are
// all signed, so a link cannot be stretched to another file, another verb or a later time. Short lived on purpose.
const enc = new TextEncoder();
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function mac(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(msg))));
}
const message = (method: string, key: string, exp: number, ct: string, fn: string) => [method, key, exp, ct, fn].join('\n');
const strong = (secret: string) => { if (!secret || secret.length < 32) throw new Error('The file link secret is missing or shorter than 32 characters.'); return secret; };

export interface FileLinkOptions { ttlSeconds?: number; contentType?: string; filename?: string; base?: string; now?: number }
/** A signed link to one file. Default 5 minutes, at most a day. */
export async function signFileUrl(secret: string, method: 'GET' | 'PUT', key: string, o: FileLinkOptions = {}): Promise<string> {
  const ttl = Math.min(Math.max(o.ttlSeconds ?? 300, 1), 86_400);
  const exp = Math.floor((o.now ?? Date.now()) / 1000) + ttl;
  const ct = method === 'PUT' ? o.contentType ?? '' : '', fn = o.filename ?? '';
  const q = new URLSearchParams({ exp: String(exp), sig: await mac(strong(secret), message(method, key, exp, ct, fn)) });
  if (fn) q.set('fn', fn);
  return `${(o.base ?? '/api/files').replace(/\/$/, '')}/${key.split('/').map(encodeURIComponent).join('/')}?${q}`;
}
/** Check a link as the file route receives it. A missing secret, a past expiry or any changed part is a refusal. */
export async function checkFileUrl(secret: string | undefined, method: string, key: string, q: URLSearchParams, contentType = '', now = Date.now()): Promise<boolean> {
  if (!secret || secret.length < 32) return false;
  const exp = Number(q.get('exp'));
  if (!Number.isInteger(exp) || exp < Math.floor(now / 1000)) return false;
  const want = await mac(secret, message(method, key, exp, method === 'PUT' ? contentType : '', q.get('fn') ?? ''));
  const got = q.get('sig') ?? '';
  if (got.length !== want.length) return false;
  let d = 0;
  for (let i = 0; i < got.length; i++) d |= got.charCodeAt(i) ^ want.charCodeAt(i);
  return d === 0;
}
