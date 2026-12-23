
// A five minute file link for the store app (REQ-094): the phone downloads a file with no header of its own, so the link
// carries the request's own session token, encrypted (AES-256-GCM) together with the one path it may read. The website's
// file route then checks that session in the database as it does for a cookie. Pure: secret and clock are passed in.
export const FILE_LINK_S = 300;
export interface FileLink { m: string | null; p: string; x: number }
async function key(secret: string) {
  if (secret.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters');
  return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`mfile|${secret}`)), 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function sealFile(member: string | null, path: string, secret: string, now = Date.now()): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(secret), new TextEncoder().encode(JSON.stringify({ m: member, p: path, x: Math.floor(now / 1000) + FILE_LINK_S } satisfies FileLink)));
  return Buffer.concat([iv, new Uint8Array(body)]).toString('base64url');
}
/** The link's contents, or null: changed, made with another secret, or past its time. */
export async function openFile(value: string | null, secret: string, now = Date.now()): Promise<FileLink | null> {
  if (!value || value.length > 2000) return null;
  try {
    const b = Buffer.from(value, 'base64url');
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12) }, await key(secret), b.subarray(12));
    const o = JSON.parse(new TextDecoder().decode(plain)) as FileLink;
    return typeof o.p === 'string' && o.x * 1000 > now ? o : null;
  } catch { return null; }
}
