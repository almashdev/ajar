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

export interface PaymentsSetup { adapter: PaymentsAdapter; mode: 'live' | 'test' | 'fake'; webhookSecret: string | null }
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
