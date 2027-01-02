import 'server-only';
import type { PayLinkFacts, PayLinkNow } from '@almash/kit/src/payments/flows.ts';
import type { PurchaseView } from '@/features/pay/PurchasePay';
import { payments } from '@/integrations/payments';

/** The pay page of a tip after the rental (AJT-): the link says what it is for, its payment the currency and the rental. The card
 *  form itself comes from the page's own read; only a link that is no longer open reads its payment here. An e-Transfer has none. */
export async function tipView(f: PayLinkFacts, now: PayLinkNow): Promise<PurchaseView> {
  const i = now.intent ?? (f.intent_id ? await payments().adapter.retrieveIntent(f.intent_id).catch(() => null) : null);
  return { number: f.reference, kind: 'tip', title: f.reason ?? 'Tip for the lister', amount_cents: f.amount_cents, currency: (i?.currency ?? 'CAD').toUpperCase(), status: f.status, request_id: i?.metadata.request_id ?? null };
}
