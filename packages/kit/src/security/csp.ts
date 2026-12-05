// Security headers and the content security policy (spec 10.6), shared by the Node entry and the local server.

export function newNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

const TURNSTILE = 'https://challenges.cloudflare.com';
// HelcimPay.js (reference platform release 50): its script and card modal come from secure.helcim.app. Only when `helcim` is on.
const HELCIM = 'https://secure.helcim.app';

// Airwallex (REQ-064, origins copied from CarmaCars csp.ts REQ-741): Airwallex.js loads from static.airwallex.com and runs its
// Drop-in (card, Apple Pay, Google Pay) in frames from checkout.airwallex.com; the demo hosts serve a sandbox key. The browser
// never calls api.airwallex.com with our key (our server does). Only when `airwallex` is on.
const AIRWALLEX = ['https://static.airwallex.com', 'https://checkout.airwallex.com', 'https://static-demo.airwallex.com', 'https://checkout-demo.airwallex.com'];

export interface CspOptions {
  /** Turnstile widget on public forms. */
  turnstile?: boolean;
  /** Ignored (owner rule 2026-11-24: Stripe is no longer a payment option, so no page loads Stripe.js). Kept so old
   *  call sites still compile; remove it from them. */
  stripe?: boolean;
  /** HelcimPay.js (its script and card modal). */
  helcim?: boolean;
  /** Airwallex Drop-in (its script, frames and calls). */
  airwallex?: boolean;
  /** Extra origins images may come from (the business's storage origin). */
  imgOrigins?: string[];
  /** Extra origins the browser may call (its own Supabase API origin, an upload bucket). */
  connectOrigins?: string[];
  /** Extra origins for media (video, audio). */
  mediaOrigins?: string[];
  /** Add upgrade-insecure-requests (on for https; off for the local http server). */
  upgrade?: boolean;
  /** Who may frame the page: 'none' unless the page is embeddable (the Zillions white-label embed is the one exception). */
  frameAncestors?: string;
  /** Allow WebAssembly (no string eval). */
  wasm?: boolean;
}

/** The nonce CSP: scripts load only from this origin (and Turnstile / HelcimPay.js when on); an inline script runs only with
 *  the per-response nonce; styles may be inline. */
export function cspHeader(nonce: string, o: CspOptions = {}): string {
  const t = o.turnstile ? ` ${TURNSTILE}` : '';
  const stripe = `${o.helcim ? ` ${HELCIM}` : ''}${o.airwallex ? ` ${AIRWALLEX.join(' ')}` : ''}`;
  const img = ['\'self\'', 'data:', 'blob:', ...(o.imgOrigins ?? [])].join(' ');
  const connect = ['\'self\'', ...(o.connectOrigins ?? []), ...(o.helcim ? [HELCIM] : []), ...(o.airwallex ? AIRWALLEX : [])].join(' ');
  const media = ['\'self\'', 'blob:', ...(o.mediaOrigins ?? o.connectOrigins ?? [])].join(' ');
  const frames = [...(o.turnstile ? [TURNSTILE] : []), ...(o.helcim ? [HELCIM] : []), ...(o.airwallex ? AIRWALLEX : [])].join(' ');
  return [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}'${o.wasm ? " 'wasm-unsafe-eval'" : ''}${t}${stripe}`,
    `style-src 'self' 'unsafe-inline'`,
    `img-src ${img} https:`,
    `font-src 'self'`,
    `media-src ${media}`,
    `connect-src ${connect}${t}`,
    `frame-src ${frames || "'none'"}`,
    `frame-ancestors ${o.frameAncestors ?? "'none'"}`,
    `worker-src 'self'`,
    `manifest-src 'self'`,
    `form-action 'self'`,
    `base-uri 'none'`,
    `object-src 'none'`,
    ...(o.upgrade === false ? [] : ['upgrade-insecure-requests'])
  ].join('; ');
}

export function securityHeaders(): Record<string, string> {
  return {
    'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=(self), payment=(self "https://secure.helcim.app" "https://checkout.airwallex.com"), usb=(), interest-cohort=()',
    'Cross-Origin-Opener-Policy': 'same-origin'
  };
}
