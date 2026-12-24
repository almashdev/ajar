import 'server-only';
import type { PaymentsDb } from '@almash/kit/src/payments/flows.ts';
import { connectRefresh } from '@almash/kit/src/payments/flows.ts';
import { airwallexPayoutsApi, runAirwallexPayouts, type AirwallexPayoutsApi } from '@almash/kit/src/payments/airwallex-payout.ts';
import { decryptField, fieldKeysFromEnv } from '@almash/kit/src/security/field-crypto.ts';
import { env } from '@/lib/env';
import { payDb, payments } from '@/integrations/payments';

// Lister payouts through Airwallex (REQ-088, kit sql/airwallex-payout.sql.tmpl). Only with the Airwallex keys; without them
// every payout stays on the manual e-Transfer To do (kit sql/manual-payout.sql.tmpl). A payout is sent only after an Admin
// approved it for a verified bank account (/admin/payouts).
let awx: AirwallexPayoutsApi | null | undefined;
function payoutsApi(): AirwallexPayoutsApi | null {
  if (awx === undefined) {
    const clientId = env('AIRWALLEX_CLIENT_ID'), apiKey = env('AIRWALLEX_API_KEY');
    awx = clientId && apiKey ? airwallexPayoutsApi({ clientId, apiKey, env: env('AIRWALLEX_ENV') === 'demo' ? 'demo' : 'prod' }) : null;
  }
  return awx;
}
// No key: the switch goes off (0106), so approved payouts get their hand To do. An Airwallex error never stops the rest of
// the payouts step (the manual To dos run after it).
export async function sendAirwallexPayouts(db: PaymentsDb): Promise<void> {
  const api = payoutsApi();
  if (!api) { await db.rpc('payout_awx_no_key'); return; }
  try { await runAirwallexPayouts(api, db, { decrypt: (stored) => decryptField(stored, fieldKeysFromEnv(process.env)) }); }
  catch (e) { console.error('airwallex payouts', e instanceof Error ? e.message : e); }
}
/** Back from the provider's form: read the account from the provider (never trust the return address itself). */
export async function refreshPayoutAccount(accountId: string, partyId: string): Promise<void> {
  try { await connectRefresh(payments().adapter, await payDb(), accountId, partyId); } catch { /* shown as not ready; the webhook also brings it */ }
}
