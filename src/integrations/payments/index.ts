import 'server-only';
import { cardSetupFromEnv, type CardSetup } from '@almash/kit/payments/provider.ts';
import { paymentsDb, type PaymentsDb } from '@almash/kit/payments/flows.ts';
import { dbHelcimStore, helcimAdapter, type HelcimAdapter } from '@almash/kit/payments/helcim.ts';
import { env, isProd } from '@/lib/env';
import { repo } from '@/lib/db/repo';

// Payments through the kit's card processor seam: PAYMENTS_PROVIDER is helcim, stripe, off or fake. A processor is on
// only with every key it needs (Helcim: HELCIM_API_TOKEN and HELCIM_VERIFIER_TOKEN; Stripe: the secret key and the
// webhook secret); with one missing cards are off and the pay pages show Interac e-Transfer instead. The fake provider
// is for tests and local work and is off in production. Chosen once per server process (the fake's memory must be one
// for every route, so it lives on globalThis).
const g = globalThis as unknown as { __ajarPayments?: CardSetup };
export async function payDb(): Promise<PaymentsDb> { return paymentsDb(await repo()); }
const lazyDb: PaymentsDb = { rpc: async <T>(fn: string, args?: Record<string, unknown>) => (await payDb()).rpc<T>(fn, args) };
export function payments(): CardSetup {
  g.__ajarPayments ??= cardSetupFromEnv({ PAYMENTS_PROVIDER: env('PAYMENTS_PROVIDER'), STRIPE_SECRET_KEY: env('STRIPE_SECRET_KEY'), STRIPE_WEBHOOK_SECRET: env('STRIPE_WEBHOOK_SECRET'),
    HELCIM_API_TOKEN: env('HELCIM_API_TOKEN'), HELCIM_VERIFIER_TOKEN: env('HELCIM_VERIFIER_TOKEN'), HELCIM_TERMINAL_ID: env('HELCIM_TERMINAL_ID'), ALMASH_ENV: isProd() ? 'production' : env('APP_ENV') },
  (token, terminalId) => helcimAdapter(token, dbHelcimStore(lazyDb), { terminalId, customerPrefix: 'AJ' }));
  return g.__ajarPayments;
}
/** Cards can be taken now (a real or test processor, not off). */
export const paymentsReady = (): boolean => { try { return payments().provider !== 'off'; } catch { return false; } };
/** The Helcim adapter, only when Helcim is the card processor (its confirm and webhook routes). */
export const helcimOnly = (): HelcimAdapter | null => { try { const p = payments(); return p.provider === 'helcim' ? (p.adapter as HelcimAdapter) : null; } catch { return null; } };
