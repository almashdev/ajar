import Link from 'next/link';
import { money } from '@/lib/format';
import { boot, setting } from '@/server/site';
import { protectionLines } from './protection-words';

/** "If something gets damaged": beside the price on the listing and on the pay page, folded until someone wants it. */
export async function Protection({ cents, currency }: { cents: number | null | undefined; currency?: string }) {
  const b = await boot();
  const lines = protectionLines({ deposit: cents ? money(cents, currency) : null, returnHours: setting(b, 'return_window_hours', 48), answerDays: setting(b, 'claim_answer_days', 3), holdDays: setting(b, 'deposit_hold_days', 30) });
  return <details className="small" data-testid="protection"><summary>If something gets damaged</summary>
    <ul>{lines.map((l) => <li key={l}>{l}</li>)}</ul><p><Link href="/terms">Read the full terms</Link></p></details>;
}
