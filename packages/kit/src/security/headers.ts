import { cspHeader, newNonce, securityHeaders, type CspOptions } from './csp.ts';

/** Everything a response gets from the security layer: the nonce CSP, HSTS, nosniff, frame rules, referrer and
 *  permissions policy. Call once per response; pass the nonce on to the page (headers `x-nonce`) so its inline scripts run. */
export function applySecurity(headers: Headers, o: CspOptions & { nonce?: string; embeddable?: boolean } = {}): { nonce: string } {
  const nonce = o.nonce ?? newNonce();
  for (const [k, v] of Object.entries(securityHeaders())) headers.set(k, v);
  // frame-ancestors in the CSP is the modern rule; an embeddable page drops the legacy X-Frame-Options
  if (o.embeddable) headers.delete('X-Frame-Options');
  headers.set('Content-Security-Policy', cspHeader(nonce, o.embeddable ? { ...o, frameAncestors: o.frameAncestors ?? '*' } : o));
  headers.set('x-nonce', nonce);
  return { nonce };
}
