import { splitJws } from '../sso/jwt.ts';
import { HubKeys } from '../sso/verify.ts';

// `x-almash-actor`: a 60 second hub-signed JWT (typ almash-actor+jwt) naming the person on whose behalf a read or
// action runs. The business then checks that person's role in its own database before answering.

export const ACTOR_TYP = 'almash-actor+jwt';
export interface Actor { staff_id: string; role: string; sid: string; aud: string }

export async function verifyActor(token: string | null | undefined, o: { slug: string; keys: HubKeys; issuer?: string; now?: number }): Promise<Actor | null> {
  if (!token) return null;
  const jws = splitJws(token);
  if (!jws || jws.header.alg !== 'EdDSA' || jws.header.typ !== ACTOR_TYP || typeof jws.header.kid !== 'string') return null;
  const key = await o.keys.get(jws.header.kid, o.now).catch(() => null);
  if (!key) return null;
  const ok = await crypto.subtle.verify({ name: 'Ed25519' }, key, jws.signature, new TextEncoder().encode(jws.signingInput)).catch(() => false);
  if (!ok) return null;
  const c = jws.payload;
  const nowS = Math.floor((o.now ?? Date.now()) / 1000);
  if (c.aud !== o.slug || typeof c.sub !== 'string' || typeof c.role !== 'string' || typeof c.sid !== 'string') return null;
  if (o.issuer && c.iss !== o.issuer) return null;
  if (typeof c.exp !== 'number' || c.exp + 5 <= nowS || typeof c.iat !== 'number' || nowS - c.iat > 90) return null;
  return { staff_id: c.sub, role: c.role, sid: c.sid, aud: c.aud };
}
