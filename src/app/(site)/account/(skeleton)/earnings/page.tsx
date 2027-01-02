import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { money } from '@/lib/format';
import { requireAccount } from '@/server/account';
import { bars, MONTHS, total, type Earnings } from '@/features/listing/earnings';

// What the lister earned in a year, month by month, and the year as a spreadsheet for their own taxes. A rental counts in
// the month it closed. The renter's service fee is never shown here.
export const metadata = privateMeta('My earnings');
export default async function EarningsPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const [a, sp] = await Promise.all([requireAccount('/account/earnings'), searchParams]);
  const e = await api<Earnings>('earnings', { account_id: a.id, year: /^20\d\d$/.test(sp.year ?? '') ? sp.year : '' });
  const cur = [e.currency, ...new Set(e.months.map((m) => m.currency).filter((c) => c !== e.currency))];
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <p><Link href="/account/payouts">Back to my payouts</Link> · <Link href="/account/statements">My monthly statements</Link></p>
      <h1>My earnings in {e.year}</h1>
      {e.years.length > 1 ? <nav className="row" aria-label="Year">{e.years.map((y) => <Link key={y} className={`btn btn--ghost btn--sm ghost sm`} aria-current={y === e.year ? 'page' : undefined} href={`/account/earnings?year=${y}`}>{y}</Link>)}</nav> : null}
      {cur.map((c) => (
        <section key={c} aria-label={`Earnings in ${c}`}>
          <ul className="stats" style={{ marginTop: 14 }}><li><strong>{money(total(e, c, 'net_cents'), c)}</strong> you kept</li><li><strong>{money(total(e, c, 'commission_cents'), c)}</strong> Ajar commission</li>{total(e, c, 'tips_cents') ? <li><strong>{money(total(e, c, 'tips_cents'), c)}</strong> of it tips</li> : null}</ul>
          {total(e, c, 'net_cents') ? <>
            <div className="earnbars" aria-hidden="true" data-testid="earn-chart">{bars(e, c).map((b) => <div key={b.month} title={`${b.month}: ${money(b.net, c)}`}><span className="bar" style={{ height: `${b.share}%` }} /><span className="m">{b.month.slice(0, 1)}</span></div>)}</div>
            <div className="scroll" tabIndex={0} role="region" aria-label={`Months in ${c}`}><table className="tbl"><thead><tr><th scope="col">Month</th><th scope="col">Rentals and sales</th><th scope="col">Commission</th><th scope="col">Tips</th><th scope="col">You kept</th></tr></thead><tbody>
              {e.months.filter((m) => m.currency === c).map((m) => <tr key={m.month}><td>{MONTHS[m.month - 1]}</td><td>{money(m.gross_cents, c)} ({m.items})</td><td>{money(m.commission_cents, c)}</td><td>{money(m.tips_cents, c)}</td><td>{money(m.net_cents, c)}</td></tr>)}
            </tbody></table></div></> : <p className="muted">Nothing earned in {e.year} yet. A rental counts in the month it closes.</p>}
        </section>
      ))}
      {e.rows.length ? <p><a className="btn btn--primary" href={`/account/earnings/earnings.csv?year=${e.year}`} download>Download {e.year} for my taxes</a></p> : null}
      <details className="small"><summary>How this is counted</summary><p>A rental counts in the month it closed, a sale when it was final and a tip when it was paid. Ajar does not file taxes for you; ask an accountant what applies to you.</p></details>
    </div>
  );
}
