import { stripeAdapter, stripeKeyMode, type PaymentsAdapter } from './adapter.ts';
import { fakePayments } from './fake.ts';

// The low-level Stripe and fake setup, kept for the fake processor (tests, local work) and for reading old Stripe
// history. Owner rule 2026-11-24: no build takes cards on Stripe any more; every build picks its card processor with
// cardSetupFromEnv below (helcim, off or fake), which never returns Stripe. Failing closed (spec 10.6): a setting that
// is missing or wrong stops the process with a plain message. The fake is refused in production.
// Production is ALMASH_ENV=production; when ALMASH_ENV is not set, NODE_ENV=production counts (set ALMASH_ENV=staging
// on a staging site, which builds with NODE_ENV=production).
export interface PaymentsEnv { PAYMENTS_PROVIDER?: string; STRIPE_SECRET_KEY?: string; STRIPE_WEBHOOK_SECRET?: string; ALMASH_ENV?: string; NODE_ENV?: string }
export class PaymentsConfigError extends Error { constructor(m: string) { super(m); this.name = 'PaymentsConfigError'; } }

export const isProduction = (env: PaymentsEnv): boolean => {
  const a = (env.ALMASH_ENV ?? '').trim().toLowerCase();
  return a ? a === 'production' : (env.NODE_ENV ?? '').trim().toLowerCase() === 'production';
};

export interface PaymentsSetup { adapter: PaymentsAdapter; mode: 'live' | 'test' | 'fake' | 'off'; webhookSecret: string | null }
export function paymentsFromEnv(env: PaymentsEnv, fetcher?: typeof fetch): PaymentsSetup {
  const prod = isProduction(env);
  const provider = (env.PAYMENTS_PROVIDER ?? '').trim().toLowerCase();
  const stop = (m: string): never => { throw new PaymentsConfigError(m); };
  if (provider !== 'stripe' && provider !== 'fake' && provider !== '') stop(`PAYMENTS_PROVIDER is "${provider}": it must be stripe or fake.`);
  if (provider === 'fake' || provider === '') {
    if (prod) stop(provider === '' ? 'PAYMENTS_PROVIDER is not set. Production takes payments only through stripe with a live key.' : 'The fake payments provider is refused in production.');
    return { adapter: fakePayments(), mode: 'fake', webhookSecret: (env.STRIPE_WEBHOOK_SECRET ?? '').trim() || 'whsec_fake' };
  }
  const key = (env.STRIPE_SECRET_KEY ?? '').trim();
  const mode = stripeKeyMode(key);
  if (!mode) stop('STRIPE_SECRET_KEY is missing or is not a Stripe secret key.');
  if (prod && mode !== 'live') stop('Production needs a live Stripe key: a test key is refused.');
  if (!prod && mode === 'live') stop('A live Stripe key is refused outside production.');
  const webhookSecret = (env.STRIPE_WEBHOOK_SECRET ?? '').trim();
  if (!/^whsec_.{8,}$/.test(webhookSecret)) stop('STRIPE_WEBHOOK_SECRET is missing: webhooks could not be verified, so payments are off.');
  return { adapter: stripeAdapter(key, fetcher), mode: mode as 'live' | 'test', webhookSecret };
}

// ---------------------------------------------------------------- the card processor seam (reference platform release 50)
// One switch, PAYMENTS_PROVIDER: helcim, off or fake. Owner rule 2026-11-24: every Almash build takes cards on Helcim
// only; Stripe is no longer a payment option anywhere (PAYMENTS_PROVIDER=stripe means cards are off). A processor is on
// only with every key it needs; one with a key missing is off, never half-configured: helcim needs HELCIM_API_TOKEN and
// HELCIM_VERIFIER_TOKEN (the webhook check). In production an unset PAYMENTS_PROVIDER means helcim (off until its keys
// exist). The fake is for local work and tests and is off in production. With cards off every card call throws CardsOffError and the pages show Interac e-Transfer instead.
export type CardProvider = 'stripe' | 'helcim' | 'airwallex' | 'off' | 'fake';
export interface CardEnv extends PaymentsEnv { HELCIM_API_TOKEN?: string; HELCIM_VERIFIER_TOKEN?: string; HELCIM_TERMINAL_ID?: string; AIRWALLEX_CLIENT_ID?: string; AIRWALLEX_API_KEY?: string; AIRWALLEX_WEBHOOK_SECRET?: string; AIRWALLEX_ENV?: string }

export function cardProvider(env: CardEnv): CardProvider {
  const p = (env.PAYMENTS_PROVIDER ?? '').trim().toLowerCase();
  const has = (v?: string) => (v ?? '').trim() !== '';
  const helcim = () => (has(env.HELCIM_API_TOKEN) && has(env.HELCIM_VERIFIER_TOKEN) ? 'helcim' : 'off');
  // REQ-064: Airwallex is the owner's card processor (one joint Almash account); it is on only with its client id and API key
  const airwallex = () => (has(env.AIRWALLEX_CLIENT_ID) && has(env.AIRWALLEX_API_KEY) ? 'airwallex' : 'off');
  if (p === 'airwallex') return airwallex();
  if (p === 'helcim') return helcim();
  if (p === '' && isProduction(env)) return airwallex();
  if (p === 'fake' || p === '') return isProduction(env) ? 'off' : 'fake';
  return 'off';
}
/** Whether cards can be taken at all (the e-Transfer fallback shows instead when not). */
export const cardsOn = (p: CardProvider): boolean => p !== 'off';

/** How long each processor can hold an authorization before its capture, in days. Helcim: a preauth is captured within
 *  7 days or it expires. Stripe and Airwallex: 7, up to about 30 with an extended authorization (Airwallex pre_auth on Visa and Mastercard). */
export function holdWindowDays(p: CardProvider, extended = false): number { return (p === 'stripe' || p === 'airwallex') && extended ? 30 : 7; }

/** The error a card call throws when cards are off: the pages say "pay by e-Transfer" instead of failing. */
export class CardsOffError extends Error {
  readonly code = 'cards_off';
  constructor() { super('Card payments are not available right now. Pay by Interac e-Transfer instead: the page shows how.'); this.name = 'CardsOffError'; }
}

/** Cards off: an adapter whose every call throws CardsOffError. */
export function offPayments(): PaymentsAdapter {
  const off = async (): Promise<never> => { throw new CardsOffError(); };
  return new Proxy({ name: 'off', mode: 'off' } as PaymentsAdapter, { get: (t, k) => (k === 'then' ? undefined : (t as unknown as Record<string | symbol, unknown>)[k] ?? off) });
}

export interface CardSetup extends PaymentsSetup { provider: CardProvider; reason: string | null }
/** The card processor of this process, chosen once. Never throws for a missing key (cards are off, with the reason);
 *  a Stripe key of the wrong mode still stops (a live key outside production, a test key in production). Helcim's
 *  adapter needs the business's store (dbHelcimStore over its PaymentsDb): pass `helcim` to build it. */
export function cardSetupFromEnv(env: CardEnv, helcim?: (token: string, terminalId: number | undefined) => PaymentsAdapter, fetcher?: typeof fetch,
  airwallex?: (c: { clientId: string; apiKey: string; env: 'prod' | 'demo' }) => PaymentsAdapter): CardSetup {
  const p = cardProvider(env);
  const asked = (env.PAYMENTS_PROVIDER ?? '').trim().toLowerCase() || (isProduction(env) ? 'airwallex' : 'fake');
  if (p === 'off') {
    const reason = asked === 'off' ? 'Card payments are switched off (PAYMENTS_PROVIDER=off).'
      : asked === 'airwallex' ? 'Airwallex needs AIRWALLEX_CLIENT_ID and AIRWALLEX_API_KEY: cards are off until both are set.'
      : asked === 'helcim' ? 'Helcim needs HELCIM_API_TOKEN and HELCIM_VERIFIER_TOKEN: cards are off until both are set.'
      : asked === 'stripe' ? 'Stripe is no longer a payment option (cards run on Airwallex): cards are off until PAYMENTS_PROVIDER=airwallex has its keys.'
      : asked === 'fake' ? 'The fake card processor is never used in production: cards are off.' : `PAYMENTS_PROVIDER "${asked}" is not airwallex, helcim, off or fake: cards are off.`;
    return { adapter: offPayments(), mode: 'off', webhookSecret: null, provider: 'off', reason };
  }
  if (p === 'airwallex') {
    if (!airwallex) return { adapter: offPayments(), mode: 'off', webhookSecret: null, provider: 'off', reason: 'Airwallex is not wired in this build: cards are off.' };
    const awxEnv = (env.AIRWALLEX_ENV ?? '').trim().toLowerCase() === 'demo' || !isProduction(env) ? 'demo' : 'prod';
    return { adapter: airwallex({ clientId: env.AIRWALLEX_CLIENT_ID!.trim(), apiKey: env.AIRWALLEX_API_KEY!.trim(), env: awxEnv }), mode: awxEnv === 'prod' ? 'live' : 'test',
      webhookSecret: (env.AIRWALLEX_WEBHOOK_SECRET ?? '').trim() || null, provider: 'airwallex', reason: null };
  }
  if (p === 'helcim') {
    if (!helcim) return { adapter: offPayments(), mode: 'off', webhookSecret: null, provider: 'off', reason: 'Helcim is not wired in this build: cards are off.' };
    const t = Number(env.HELCIM_TERMINAL_ID ?? '');
    return { adapter: helcim(env.HELCIM_API_TOKEN!.trim(), Number.isFinite(t) && t > 0 ? t : undefined), mode: isProduction(env) ? 'live' : 'test', webhookSecret: env.HELCIM_VERIFIER_TOKEN!.trim(), provider: 'helcim', reason: null };
  }
  const s = paymentsFromEnv({ ...env, PAYMENTS_PROVIDER: p }, fetcher);
  return { ...s, provider: p, reason: null };
}
