import 'server-only';
import { cardSetupFromEnv, type CardSetup } from '@almash/kit/src/payments/provider.ts';
import { paymentsDb, type PaymentsDb } from '@almash/kit/src/payments/flows.ts';
import { airwallexAdapter, type AirwallexAdapter } from '@almash/kit/src/payments/airwallex.ts';
import { airwallexApi } from '@almash/kit/src/payments/airwallex-api.ts';
import { cardRefusedAlert } from '@almash/kit/src/payments/refusal.ts';
import { env, isProd } from '@/lib/env';
import { repo } from '@/lib/db/repo';
import { sendEmail } from '@/server/mail';

// Payments through the kit's card processor seam (nothing on Stripe): PAYMENTS_PROVIDER is airwallex, off or fake,
// and production defaults to airwallex (REQ-064, one joint Almash account). Airwallex is on only with AIRWALLEX_CLIENT_ID
// and AIRWALLEX_API_KEY (AIRWALLEX_WEBHOOK_SECRET for the webhook);
// with one missing cards are off and the pay pages show Interac e-Transfer instead. The fake provider
// is for tests and local work; on the live site asking for it means off. Chosen once per server process (the fake's memory must be one
// for every route, so it lives on globalThis).
const g = globalThis as unknown as { __ajarPayments?: CardSetup };
export async function payDb(): Promise<PaymentsDb> { return paymentsDb(await repo()); }
/** A payment that will not open, or a card form that did not open for the payer: one alert and one To do for each payment, and the Admins' email. */
export const cardRefused = cardRefusedAlert(payDb, { email: (n) => sendEmail('card_payment_refused', n.to, { title: n.title, detail: n.detail, url: n.url }) });
export function payments(): CardSetup {
  g.__ajarPayments ??= cardSetupFromEnv({ PAYMENTS_PROVIDER: isProd() && env('PAYMENTS_PROVIDER') === 'fake' ? 'off' : env('PAYMENTS_PROVIDER'), AIRWALLEX_CLIENT_ID: env('AIRWALLEX_CLIENT_ID'), AIRWALLEX_API_KEY: env('AIRWALLEX_API_KEY'), AIRWALLEX_WEBHOOK_SECRET: env('AIRWALLEX_WEBHOOK_SECRET'), AIRWALLEX_ENV: env('AIRWALLEX_ENV'), ALMASH_ENV: isProd() ? 'production' : 'test' },
  (c) => airwallexAdapter(airwallexApi(c), { env: c.env, descriptor: 'AJAR', brand: 'Ajar', customerPrefix: 'AJ', onRefused: cardRefused }));
  return g.__ajarPayments;
}
/** The card processor for a charge or a hold on the card on file, in the currency of the rental (the kit's flows name none,
 *  so the processor would take Canadian dollars). */
export function cardIn(currency: string) {
  const a = payments().adapter;
  return { ...a, chargeOffSession: (r: Parameters<typeof a.chargeOffSession>[0]) => a.chargeOffSession({ ...r, currency }) };
}
/** Cards can be taken now (a real or test processor, not off). */
export const paymentsReady = (): boolean => { try { return payments().provider !== 'off'; } catch { return false; } };
/** The Airwallex adapter, only when Airwallex is the card processor (its confirm and webhook routes). */
export const airwallexOnly = (): AirwallexAdapter | null => { try { const p = payments(); return p.provider === 'airwallex' ? (p.adapter as AirwallexAdapter) : null; } catch { return null; } };
