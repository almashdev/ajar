import type { Block } from '@almash/kit/native-app/view';
import { appUrl } from '@/lib/env';
import { day, money } from '@/lib/format';
import { owedTotal, type OwedRow } from '@/features/pay/owed';

/** Still to pay, as on the website. The app takes no cards, so Pay opens the same list (or the rental) on the website. */
export function owedBlocks(rows: OwedRow[], page: string): Block[] {
  if (!rows.length) return [];
  const total = owedTotal(rows);
  return [{ t: 'panel', tone: 'warn', title: total ? `Still to pay: ${money(total.cents, total.currency)}` : 'Still to pay', blocks: rows.flatMap((r): Block[] => [
    { t: 'p', text: `${r.title}: ${money(r.cents, r.currency)}` }, { t: 'quiet', text: [r.note, r.dueOn ? `${r.overdue ? 'Overdue since' : 'Due'} ${day(r.dueOn)}.` : '', r.how].filter(Boolean).join(' ') },
    ...(r.how ? [] : [{ t: 'button', label: 'Pay on ajar.rent', kind: 'primary', to: `${appUrl()}${r.href ?? `${page}#owed`}` } as Block])]) }];
}
