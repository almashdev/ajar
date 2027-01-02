import '@almash/kit/sign-docs/sign-docs.css';
import '@almash/kit/supplier-quotes/supplier-quotes.css';
import { SupplierQuotes } from '@almash/kit/supplier-quotes/SupplierQuotes';
import { QUOTE_WORDS, startFor, type Board } from '@/features/people/quote-words';
import { day } from '@/lib/format';
import { todayToronto } from '@/features/games/rules';
import { asStaff, requireStaff } from '@/server/staff';

// Prices of suppliers side by side (kit supplier-quotes, 0291): what a renter or a lead needs, each answer beside the others, and the
// next step with each supplier. Staff write to the supplier themselves; nothing is sent from here.
export const dynamic = 'force-dynamic';
export default async function Quotes({ searchParams }: { searchParams: Promise<{ lead?: string; on?: string }> }) {
  await requireStaff('/staff/supplier-quotes');
  const { lead, on } = await searchParams;
  const [board, about] = await Promise.all([asStaff<Board>('staff_read', 'quotes_board'), lead && /^[0-9a-f-]{36}$/.test(lead) ? asStaff<{ name: string | null } | null>('staff_read', 'lead', { id: lead }).catch(() => null) : null]);
  const today = todayToronto(), due = [...board.due.filter((d) => d.id === on), ...board.due.filter((d) => d.id !== on)];
  return (<>
    <h1>Supplier quotes</h1>
    <p className="muted">Ask more than one supplier, write down each answer, and compare. A price counts once you have checked it.</p>
    {board.due.length ? <section className="card stack" aria-labelledby="due-h" data-testid="quotes-due"><h2 id="due-h" style={{ marginTop: 0 }}>Do next</h2>
      <ul>{due.map((d, i) => <li key={`${d.what}-${d.id}-${i}`} data-row={d.id}><strong>{d.supplier}</strong>: {d.words} <span className={`badge ${d.due.slice(0, 10) < today ? 'bad' : 'warn'}`}>{day(d.due)}</span></li>)}</ul></section> : null}
    <SupplierQuotes board={{ items: board.items, suppliers: board.suppliers }} words={QUOTE_WORDS} start={startFor(about ? lead : undefined, about?.name)} />
  </>);
}
