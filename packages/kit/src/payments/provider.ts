import { stripeAdapter, stripeKeyMode, type PaymentsAdapter } from './adapter.ts';
import { fakePayments } from './fake.ts';

// Which payments provider a process uses, decided once from its environment, failing closed (spec 10.6). A setting
// that is missing or wrong stops the process with a plain message; it never falls back to something that looks like
// it works. The rules:
//   production  PAYMENTS_PROVIDER must be `stripe` with a LIVE secret key and a webhook secret. The fake provider and
//               test keys are refused, so a production site can never "take" a payment that moves no money.
//   elsewhere   `fake` (the default when PAYMENTS_PROVIDER is not set) or `stripe` with a TEST key. A live key is
//               refused, so a laptop, a CI run or a staging site can never charge a real card or pay out real money.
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
// One switch, PAYMENTS_PROVIDER: helcim, stripe, off or fake. A processor is on only with every key it needs; a
// processor with a key missing is off, never half-configured: helcim needs HELCIM_API_TOKEN and HELCIM_VERIFIER_TOKEN (the
// webhook check), stripe needs STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET. The fake is for local work and tests and is
// off in production. With cards off every card call throws CardsOffError and the pages show Interac e-Transfer instead.
export type CardProvider = 'stripe' | 'helcim' | 'off' | 'fake';
export interface CardEnv extends PaymentsEnv { HELCIM_API_TOKEN?: string; HELCIM_VERIFIER_TOKEN?: string; HELCIM_TERMINAL_ID?: string }

export function cardProvider(env: CardEnv): CardProvider {
  const p = (env.PAYMENTS_PROVIDER ?? '').trim().toLowerCase();
  const has = (v?: string) => (v ?? '').trim() !== '';
  if (p === 'helcim') return has(env.HELCIM_API_TOKEN) && has(env.HELCIM_VERIFIER_TOKEN) ? 'helcim' : 'off';
  if (p === 'stripe') return has(env.STRIPE_SECRET_KEY) && has(env.STRIPE_WEBHOOK_SECRET) ? 'stripe' : 'off';
  if (p === 'fake' || p === '') return isProduction(env) ? 'off' : 'fake';
  return 'off';
}
/** Whether cards can be taken at all (the e-Transfer fallback shows instead when not). */
export const cardsOn = (p: CardProvider): boolean => p !== 'off';

/** How long each processor can hold an authorization before its capture, in days. Helcim: a preauth is captured within
 *  7 days or it expires. Stripe: 7, up to about 30 with an extended authorization. */
export function holdWindowDays(p: CardProvider, extended = false): number { return p === 'stripe' && extended ? 30 : 7; }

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
export function cardSetupFromEnv(env: CardEnv, helcim?: (token: string, terminalId: number | undefined) => PaymentsAdapter, fetcher?: typeof fetch): CardSetup {
  const p = cardProvider(env);
  const asked = (env.PAYMENTS_PROVIDER ?? '').trim().toLowerCase() || 'fake';
  if (p === 'off') {
    const reason = asked === 'off' ? 'Card payments are switched off (PAYMENTS_PROVIDER=off).'
      : asked === 'helcim' ? 'Helcim needs HELCIM_API_TOKEN and HELCIM_VERIFIER_TOKEN: cards are off until both are set.'
      : asked === 'stripe' ? 'Stripe needs STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET: cards are off until both are set.'
      : asked === 'fake' ? 'The fake card processor is never used in production: cards are off.' : `PAYMENTS_PROVIDER "${asked}" is not helcim, stripe, off or fake: cards are off.`;
    return { adapter: offPayments(), mode: 'off', webhookSecret: null, provider: 'off', reason };
  }
  if (p === 'helcim') {
    if (!helcim) return { adapter: offPayments(), mode: 'off', webhookSecret: null, provider: 'off', reason: 'Helcim is not wired in this build: cards are off.' };
    const t = Number(env.HELCIM_TERMINAL_ID ?? '');
    return { adapter: helcim(env.HELCIM_API_TOKEN!.trim(), Number.isFinite(t) && t > 0 ? t : undefined), mode: isProduction(env) ? 'live' : 'test', webhookSecret: env.HELCIM_VERIFIER_TOKEN!.trim(), provider: 'helcim', reason: null };
  }
  const s = paymentsFromEnv({ ...env, PAYMENTS_PROVIDER: p }, fetcher);
  return { ...s, provider: p, reason: null };
}
