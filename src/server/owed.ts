import { appUrl } from '@/lib/env';
import { day, money } from '@/lib/format';
import { api } from '@/lib/db/repo';
import { payments } from '@/integrations/payments';
import { boot, setting } from '@/server/site';
import type { OwedRow } from '@almash/kit/payments/owed';
import { owedRows, type OwedRaw } from '@/features/pay/owed';

/** What this member still has to pay, everywhere or on one rental. The database picks the rows and the amounts. */
export async function stillToPay(accountId: string, requestId?: string): Promise<OwedRow[]> {
  const raw = await api<OwedRaw[]>('owed', { account_id: accountId, id: requestId ?? null });
  // on the rental itself the accepted rental has its own box with the ways to pay
  const rows = requestId ? raw.filter((r) => r.kind !== 'rental' || r.sent) : raw;
  return rows.length ? owedRows(rows, payments().provider === 'off' ? setting(await boot(), 'etransfer_email', '') || null : null) : [];
}
/** The same list in the app. The app takes no cards, so Pay opens it (or the rental) on the website. */
export const owedOn = (page: string) => ({ money, day, to: (r: OwedRow) => `${appUrl()}${r.href ?? `${page}#owed`}` });
