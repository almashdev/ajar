import Link from 'next/link';
import { day, money } from '@/lib/format';
import { Form } from '@/features/forms/Form';
import { payOwed } from '@/server/actions/pay';
import { owedTotal, type OwedRow } from './owed';

// Still to pay: one row for each open amount, each with its own Pay button (the kit's OwedList takes its place in 0.75.0).
export function OwedList({ rows }: { rows: OwedRow[] }) {
  if (!rows.length) return null;
  const total = owedTotal(rows);
  return (
    <section id="owed" style={{ marginBottom: 16 }} aria-labelledby="owed-h" data-testid="owed">
      <div className="sec-head"><h2 id="owed-h">Still to pay</h2>{total ? <strong data-testid="owed-total">{money(total.cents, total.currency)}</strong> : null}</div>
      <ul className="now">{rows.map((r) => (
        <li key={r.key} className={r.overdue ? 'hot' : 'need'}>
          <span><b>{r.title}: {money(r.cents, r.currency)}</b><small>{r.note}{r.dueOn ? <> {r.overdue ? <strong>Overdue since {day(r.dueOn)}.</strong> : `Due ${day(r.dueOn)}.`}</> : null}{r.how ? ` ${r.how}` : ''}</small></span>
          {r.how ? null : r.href ? <Link className="btn btn--primary btn--sm sm" href={r.href}>Pay</Link>
            : <Form action={payOwed} submit="Pay" busyText="Opening" variant="sm" className="" testId={`pay-${r.key}`}><input type="hidden" name="reference" value={r.key} /></Form>}
        </li>))}</ul>
    </section>
  );
}
