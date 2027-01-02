import { asStaff, requireStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { day } from '@/lib/format';

// Currencies (YP-35): the currencies listers may price in, the newest rate of each and where it came from. The rates
// job saves the Bank of Canada's rate every day; Finance or Admin types today's rate when the bank has none (a typed
// rate wins for that day). The list itself is the "currencies" setting.
interface Row { currency: string; per_base: number | null; day: string | null; source: string | null; by: string | null; listers: number }
interface H { currency: string; day: string; per_base: number; source: string }
const SRC: Record<string, string> = { bank: 'Bank of Canada', manual: 'Typed by our team' };
export default async function Currencies() {
  const st = await requireStaff('/staff/currencies');
  const d = await asStaff<{ base: string; auto: boolean; rows: Row[]; history: H[] }>('staff_read', 'currencies');
  return (<>
    <h1>Currencies</h1>
    <p className="muted">Ajar&rsquo;s base currency is {d.base}. A lister may price in any currency below; renters pay in it and reports add everything up in {d.base} at the rate of the day each rental was paid. {d.auto ? 'Rates are fetched once a day.' : 'Daily fetching is off in Settings, so type the rates here.'}</p>
    <Table label="Currencies" head={['Currency', `For 1 ${d.base}`, 'Rate date', 'Source', 'Listers using it']} empty="Only the base currency is on the list. Add currencies in Settings."
      ids={d.rows.map((r) => r.currency)} rows={d.rows.map((r) => [r.currency, r.per_base === null ? 'No rate yet' : String(Number(r.per_base)), r.day ? day(r.day) : '', r.source ? `${SRC[r.source] ?? r.source}${r.by ? ` (${r.by})` : ''}` : '', String(r.listers)])} />
    {(st.role === 'admin' || st.role === 'finance') && d.rows.length ? <><h2>Type today&rsquo;s rate</h2>
      <Do name="fx_set" label="Save the rate" done="Saved. Prices use it from now on.">
        <div className="row"><label className="field"><span>Currency</span><select name="currency">{d.rows.map((r) => <option key={r.currency} value={r.currency}>{r.currency}</option>)}</select></label>
          <label className="field"><span>How many for 1 {d.base}</span><input name="per_base" inputMode="decimal" required placeholder="0.72" /></label></div></Do></> : null}
    <h2>Recent rates</h2>
    <Table label="Recent rates" head={['Date', 'Currency', `For 1 ${d.base}`, 'Source']} rows={d.history.map((h) => [day(h.day), h.currency, String(Number(h.per_base)), SRC[h.source] ?? h.source])} empty="No rates yet. The first ones arrive with the next daily run." />
  </>);
}
