import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { generateEd25519, signJws, type Jwk } from './jwt.ts';
import { SSO_TYP, DEFAULT_ISSUER } from './verify.ts';
import { ACTOR_TYP } from '../internal/actor.ts';

// A fake hub for tests and end-to-end runs (spec 8.1 step 8). Load it only by dynamic import() from a test, never from
// a production path. It issues real Ed25519-signed assertions and actor tokens, publishes /.well-known/jwks.json, and
// answers the sign-in redirect, the code exchange and the 5-minute check.

export interface FakeStaff { id: string; email: string; name: string; role: string; functions?: string[]; owner?: boolean; aal?: 'aal1' | 'aal2' }

export class FakeHub {
  readonly kid: string;
  private priv: CryptoKey;
  readonly publicJwk: Jwk;
  readonly issuer: string;
  private constructor(priv: CryptoKey, publicJwk: Jwk, issuer: string) { this.priv = priv; this.publicJwk = publicJwk; this.issuer = issuer; this.kid = publicJwk.kid!; }
  static async create(kid = 'hub-test-1', issuer = DEFAULT_ISSUER) {
    const k = await generateEd25519(kid);
    return new FakeHub(k.privateKey, k.publicJwk, issuer);
  }
  get jwks() { return { keys: [this.publicJwk] }; }

  /** An assertion for one business sign-in. Overrides let a test forge bad ones (wrong aud, old iat, no second factor). */
  async assertion(o: { aud: string; nonce: string; staff: FakeStaff; now?: number; overrides?: Record<string, unknown>; header?: Record<string, unknown> }): Promise<string> {
    const iat = Math.floor((o.now ?? Date.now()) / 1000);
    const payload = {
      iss: this.issuer, aud: o.aud, sub: o.staff.id, sid: crypto.randomUUID(), email: o.staff.email, name: o.staff.name, role: o.staff.role,
      functions: o.staff.functions ?? [], owner: o.staff.owner ?? false, aal: o.staff.aal ?? 'aal2', sfa: iat - 30, mv: 1, nonce: o.nonce,
      iat, exp: iat + 300, jti: crypto.randomUUID().replace(/-/g, '').slice(0, 22), ...o.overrides
    };
    return signJws({ alg: 'EdDSA', typ: SSO_TYP, kid: this.kid, ...o.header }, payload, this.priv);
  }
  /** A 60 second actor token (header x-almash-actor). */
  async actor(o: { aud: string; staffId: string; role: string; sid?: string; now?: number }): Promise<string> {
    const iat = Math.floor((o.now ?? Date.now()) / 1000);
    return signJws({ alg: 'EdDSA', typ: ACTOR_TYP, kid: this.kid }, { iss: this.issuer, aud: o.aud, sub: o.staffId, role: o.role, sid: o.sid ?? crypto.randomUUID(), iat, exp: iat + 60 }, this.priv);
  }

  /** A real HTTP server: GET /.well-known/jwks.json, GET /sso/authorize (redirects back with a code), POST
   *  /internal/v1/sso/exchange, POST /internal/v1/sso/check. One staff member signs in, whoever asks. */
  async listen(o: { staff: FakeStaff; redirects: Record<string, string>; port?: number }): Promise<{ url: string; close(): Promise<void>; revoke(sid: string): void }> {
    const codes = new Map<string, { slug: string; nonce: string }>();
    const revoked = new Set<string>();
    const sids = new Map<string, string>();
    const server: Server = createServer(async (req, res) => {
      const u = new URL(req.url ?? '/', 'http://hub.test');
      const send = (status: number, body: unknown, headers: Record<string, string> = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(body)); };
      if (u.pathname === '/.well-known/jwks.json') return send(200, this.jwks);
      if (u.pathname === '/sso/authorize') {
        const slug = u.searchParams.get('biz') ?? '', state = u.searchParams.get('state') ?? '', nonce = u.searchParams.get('nonce') ?? '';
        const target = o.redirects[slug];
        if (!target) return send(403, { error: 'no access' });
        const code = crypto.randomUUID().replace(/-/g, '') + 'ab';
        codes.set(code, { slug, nonce });
        res.writeHead(302, { location: `${target}?code=${code}&state=${encodeURIComponent(state)}` }); return res.end();
      }
      if (u.pathname === '/internal/v1/sso/exchange' && req.method === 'POST') {
        let raw = ''; for await (const c of req) raw += c;
        const code = (JSON.parse(raw || '{}') as { code?: string }).code ?? '';
        const c = codes.get(code); codes.delete(code);   // single use
        if (!c) return send(400, { error: { code: 'bad_code', message: 'The code is not valid.' } });
        const a = await this.assertion({ aud: c.slug, nonce: c.nonce, staff: o.staff });
        sids.set(JSON.parse(Buffer.from(a.split('.')[1]!, 'base64url').toString()).sid, c.slug);
        return send(200, { assertion: a });
      }
      if (u.pathname === '/internal/v1/sso/check' && req.method === 'POST') {
        let raw = ''; for await (const c of req) raw += c;
        const { sid } = JSON.parse(raw || '{}') as { sid?: string };
        const active = !!sid && !revoked.has(sid);
        return send(200, { active, role: o.staff.role, functions: o.staff.functions ?? [], mv: 1, sfa: Math.floor(Date.now() / 1000) });
      }
      send(404, { error: { code: 'not_found', message: 'Not found.' } });
    });
    await new Promise<void>((r) => server.listen(o.port ?? 0, '127.0.0.1', () => r()));
    const port = (server.address() as AddressInfo).port;
    return { url: `http://127.0.0.1:${port}`, revoke: (sid) => revoked.add(sid), close: () => new Promise<void>((r) => server.close(() => r())) };
  }
}
