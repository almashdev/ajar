// Compact JWS helpers on Web Crypto only (Ed25519). No dependencies, runs in Node 22 and in workers.

export const b64uToBytes = (s: string): Uint8Array<ArrayBuffer> => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
export const bytesToB64u = (b: Uint8Array): string => {
  let bin = '';
  for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const textToB64u = (s: string) => bytesToB64u(new TextEncoder().encode(s));
export const b64uToText = (s: string) => new TextDecoder().decode(b64uToBytes(s));

export interface Jwk { kty: string; crv?: string; x?: string; kid?: string; alg?: string; use?: string }

export async function importEd25519Public(jwk: Jwk): Promise<CryptoKey | null> {
  if (jwk.kty !== 'OKP' || jwk.crv !== 'Ed25519' || !jwk.x) return null;
  try { return await crypto.subtle.importKey('jwk', { kty: 'OKP', crv: 'Ed25519', x: jwk.x }, { name: 'Ed25519' }, false, ['verify']); } catch { return null; }
}

/** Splits a compact JWS into its parts without checking anything. Null when it is not three base64url parts. */
export function splitJws(token: string): { header: Record<string, unknown>; payload: Record<string, unknown>; signingInput: string; signature: Uint8Array<ArrayBuffer> } | null {
  if (typeof token !== 'string' || token.length > 8192) return null;
  const p = token.split('.');
  if (p.length !== 3 || !p.every((x) => /^[A-Za-z0-9_-]+$/.test(x))) return null;
  try {
    const header = JSON.parse(b64uToText(p[0]!)) as Record<string, unknown>;
    const payload = JSON.parse(b64uToText(p[1]!)) as Record<string, unknown>;
    if (!header || typeof header !== 'object' || !payload || typeof payload !== 'object') return null;
    return { header, payload, signingInput: `${p[0]}.${p[1]}`, signature: b64uToBytes(p[2]!) };
  } catch { return null; }
}

/** Signs a compact JWS with an Ed25519 private key. Used by the fake hub in tests and by the hub itself. */
export async function signJws(header: Record<string, unknown>, payload: Record<string, unknown>, key: CryptoKey): Promise<string> {
  const input = `${textToB64u(JSON.stringify(header))}.${textToB64u(JSON.stringify(payload))}`;
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, key, new TextEncoder().encode(input)));
  return `${input}.${bytesToB64u(sig)}`;
}

/** A fresh Ed25519 key pair and its public JWK (with kid), for tests and the fake hub. */
export async function generateEd25519(kid: string): Promise<{ privateKey: CryptoKey; publicJwk: Jwk }> {
  const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as Jwk;
  return { privateKey: pair.privateKey, publicJwk: { kty: 'OKP', crv: 'Ed25519', x: jwk.x, kid, alg: 'EdDSA', use: 'sig' } };
}
