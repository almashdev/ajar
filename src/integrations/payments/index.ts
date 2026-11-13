import 'server-only';
import { paymentsFromEnv, type PaymentsSetup } from '@almash/kit/payments/provider.ts';
import { paymentsDb, type PaymentsDb } from '@almash/kit/payments/flows.ts';
import { env, isProd } from '@/lib/env';
import { repo } from '@/lib/db/repo';

// Payments through the kit: Stripe in production (a live key and a webhook secret, or the deploy stops), the fake
// provider for tests and local work. Chosen once; a wrong setting is an error at the first use, never a silent test
// charge in production.
// kept on globalThis: the fake provider's memory must be one for every route of the server process
const g = globalThis as unknown as { __ajarPayments?: PaymentsSetup };
export function payments(): PaymentsSetup {
  g.__ajarPayments ??= paymentsFromEnv({ PAYMENTS_PROVIDER: env('PAYMENTS_PROVIDER'), STRIPE_SECRET_KEY: env('STRIPE_SECRET_KEY'), STRIPE_WEBHOOK_SECRET: env('STRIPE_WEBHOOK_SECRET'), ALMASH_ENV: isProd() ? 'production' : env('APP_ENV') });
  return g.__ajarPayments;
}
export const paymentsReady = (): boolean => { try { payments(); return true; } catch { return false; } };
export async function payDb(): Promise<PaymentsDb> { return paymentsDb(await repo()); }
