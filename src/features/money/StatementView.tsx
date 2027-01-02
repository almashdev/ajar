import { day, money } from '@/lib/format';
import { lineWords, monthName, netWords, type Statement } from './words';

/** One monthly statement as the lister reads it: their own page and the page where Finance approves it are this one. */
export function StatementView({ s }: { s: Statement }) {
  const m = (c: number) => money(c, s.currency);
  return (
    <div className="stack" data-testid="statement">
      <div className="scroll" tabIndex={0} role="region" aria-label={`Statement of ${monthName(s.month)}`}><table className="tbl"><thead><tr><th scope="col">Date</th><th scope="col">What</th><th scope="col">Amount</th></tr></thead>
        <tbody><tr><td>{day(s.month)}</td><td>Carried forward from before</td><td>{m(s.carried_cents)}</td></tr>
          {s.lines.map((l) => <tr key={l.id}><td>{day(l.on_day)}</td><td>{l.title}<br /><span className="small muted">{lineWords(l, m)}</span></td><td>{m(l.cents)}</td></tr>)}</tbody></table></div>
      <dl className="kv"><dt><strong>{netWords(s.net_cents)}</strong></dt><dd><strong data-testid="statement-net">{m(Math.abs(s.net_cents))}</strong></dd></dl>
      {s.waiting.length ? <section data-testid="statement-waiting"><h2>Not collected yet</h2><p className="small muted">You earned this, and the customer has not paid it to us yet. It is not in the amount above. It comes on the statement of the month it is paid.</p>
        <ul>{s.waiting.map((w) => <li key={w.ref}>{w.title} ({w.ref}): {m(w.cents)}. {w.why}</li>)}</ul></section> : null}
      {s.note ? <><h2>A note from our team</h2><p style={{ whiteSpace: 'pre-line' }}>{s.note}</p></> : null}
    </div>
  );
}
