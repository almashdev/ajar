import { api } from '@/lib/db/repo';
import { payments } from '@/integrations/payments';
import { boot, setting } from '@/server/site';
import { owedRows, type OwedRaw, type OwedRow } from '@/features/pay/owed';

/** What this member still has to pay, everywhere or on one rental. The database picks the rows and the amounts. */
export async function stillToPay(accountId: string, requestId?: string): Promise<OwedRow[]> {
  const raw = await api<OwedRaw[]>('owed', { account_id: accountId, id: requestId ?? null });
  // on the rental itself the accepted rental has its own box with the ways to pay
  const rows = requestId ? raw.filter((r) => r.kind !== 'rental' || r.sent) : raw;
  return rows.length ? owedRows(rows, payments().provider === 'off' ? setting(await boot(), 'etransfer_email', '') || null : null) : [];
}
