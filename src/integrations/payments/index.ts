import 'server-only';
import { cardSetupFromEnv, type CardSetup } from '@almash/kit/src/payments/provider.ts';
import { paymentsDb, type PaymentsDb } from '@almash/kit/src/payments/flows.ts';
import { dbHelcimStore, helcimAdapter, type HelcimAdapter } from '@almash/kit/src/payments/helcim.ts';
import { airwallexAdapter, type AirwallexAdapter } from '@almash/kit/src/payments/airwallex.ts';
import { airwallexApi } from '@almash/kit/src/payments/airwallex-api.ts';
import { env, isProd } from '@/lib/env';
import { repo } from '@/lib/db/repo';

// Payments through the kit's card processor seam (nothing on Stripe): PAYMENTS_PROVIDER is airwallex, helcim, off or fake,
// and production defaults to airwallex (REQ-064, one joint Almash account). Airwallex is on only with AIRWALLEX_CLIENT_ID
// and AIRWALLEX_API_KEY (AIRWALLEX_WEBHOOK_SECRET for the webhook); Helcim only with HELCIM_API_TOKEN
// and HELCIM_VERIFIER_TOKEN; with one missing cards are off and the pay pages show Interac e-Transfer instead. The fake provider
// is for tests and local work and is off in production. Chosen once per server process (the fake's memory must be one
// for every route, so it lives on globalThis).
const g = globalThis as unknown as { __ajarPayments?: CardSetup };
export async function payDb(): Promise<PaymentsDb> { return paymentsDb(await repo()); }
const lazyDb: PaymentsDb = { rpc: async <T>(fn: string, args?: Record<string, unknown>) => (await payDb()).rpc<T>(fn, args) };
export function payments(): CardSetup {
  g.__ajarPayments ??= cardSetupFromEnv({ PAYMENTS_PROVIDER: env('PAYMENTS_PROVIDER'), HELCIM_API_TOKEN: env('HELCIM_API_TOKEN'), HELCIM_VERIFIER_TOKEN: env('HELCIM_VERIFIER_TOKEN'), HELCIM_TERMINAL_ID: env('HELCIM_TERMINAL_ID'), AIRWALLEX_CLIENT_ID: env('AIRWALLEX_CLIENT_ID'), AIRWALLEX_API_KEY: env('AIRWALLEX_API_KEY'), AIRWALLEX_WEBHOOK_SECRET: env('AIRWALLEX_WEBHOOK_SECRET'), AIRWALLEX_ENV: env('AIRWALLEX_ENV'), ALMASH_ENV: isProd() ? 'production' : env('APP_ENV') },
  (token, terminalId) => helcimAdapter(token, dbHelcimStore(lazyDb), { terminalId, customerPrefix: 'AJ' }), undefined,
  (c) => airwallexAdapter(airwallexApi(c), { env: c.env, descriptor: 'AJAR', brand: 'Ajar', customerPrefix: 'AJ' }));
  return g.__ajarPayments;
}
/** Cards can be taken now (a real or test processor, not off). */
export const paymentsReady = (): boolean => { try { return payments().provider !== 'off'; } catch { return false; } };
/** The Helcim adapter, only when Helcim is the card processor (its confirm and webhook routes). */
export const helcimOnly = (): HelcimAdapter | null => { try { const p = payments(); return p.provider === 'helcim' ? (p.adapter as HelcimAdapter) : null; } catch { return null; } };
/** The Airwallex adapter, only when Airwallex is the card processor (its confirm and webhook routes). */
export const airwallexOnly = (): AirwallexAdapter | null => { try { const p = payments(); return p.provider === 'airwallex' ? (p.adapter as AirwallexAdapter) : null; } catch { return null; } };
