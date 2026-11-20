import { asStaff, requireStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { boot } from '@/server/site';
import { day, money } from '@/lib/format';

// Promo codes (row 100): Marketing and Admin make codes with rules and stop them; everyone sees how they are used.
// Ajar pays every discount; the ledger books it to Promotions and goodwill credit.
type Row = { code: string; kind: 'percent' | 'flat' | 'fee_percent'; value: number; label: string | null; active: boolean; expires_at: string | null; starts_at: string | null; min_days: number | null; min_units: number | null;
  min_subtotal_cents: number | null; category_id: string | null; max_uses: number | null; uses: number; first_rental: boolean; discount_cents: number };
const what = (r: Row) => r.kind === 'flat' ? `${money(r.value)} off` : r.kind === 'percent' ? `${r.value}% off` : `${r.value}% off the service fee`;
const rules = (r: Row) => [r.min_days ? `${r.min_days}+ days` : '', r.min_units ? `${r.min_units}+ items` : '', r.min_subtotal_cents ? `${money(r.min_subtotal_cents)}+` : '', r.category_id ?? '', r.first_rental ? 'first rental' : '',
  r.starts_at ? `from ${day(r.starts_at)}` : '', r.expires_at ? `until ${day(r.expires_at)}` : ''].filter(Boolean).join(', ') || 'None';
export default async function Promos() {
  const s = await requireStaff('/staff/promos');
  const [r, b] = await Promise.all([asStaff<{ rows: Row[]; game: { issued: number; used: number } }>('staff_read', 'promos'), boot()]);
  const edit = s.role === 'admin' || s.role === 'marketing';
  return (
    <>
      <h1>Promo codes</h1>
      <p className="muted">Renters enter a code on the rent form. A code takes a percent off the rental, an amount off, or a percent off the service fee. Ajar pays the discount; listers always get their full share. Game prizes: {r.game.issued} sent, {r.game.used} used.</p>
      <Table label="Promo codes" empty="No codes yet." head={['Code', 'Gives', 'Rules', 'Used', 'Given away', ...(edit ? ['Stop'] : [])]} rows={r.rows.map((x) => [<strong key="c">{x.code}{x.active ? '' : ' (stopped)'}</strong>, what(x), rules(x),
        `${x.uses}${x.max_uses ? ` of ${x.max_uses}` : ''}`, money(x.discount_cents), ...(edit && x.active ? [<Do key="s" name="promo_save" values={{ code: x.code, action: 'stop' }} label="Stop" done="Stopped." />] : edit ? [''] : [])])} />
      {edit ? <>
        <h2>Make a code</h2>
        <Do name="promo_save" label="Make the code" done="Made. It works on the rent form now.">
          <div className="grid2">
            <label className="field"><span>Code</span><input name="code" required pattern="[A-Za-z0-9-]{4,24}" placeholder="SPRING15" /></label>
            <label className="field"><span>Gives</span><select name="kind" defaultValue="percent"><option value="percent">Percent off the rental</option><option value="flat">Amount off</option><option value="fee_percent">Percent off the service fee</option></select></label>
            <label className="field"><span>Percent or amount</span><input name="value" required inputMode="decimal" placeholder="15" /></label>
            <label className="field"><span>Label renters see (optional)</span><input name="label" maxLength={120} placeholder="15% off spring rentals" /></label>
            <label className="field"><span>Starts (optional)</span><input name="starts" type="date" /></label>
            <label className="field"><span>Ends (optional)</span><input name="expires" type="date" /></label>
            <label className="field"><span>Rentals of at least (days)</span><input name="min_days" type="number" inputMode="numeric" min={1} max={365} /></label>
            <label className="field"><span>At least this many items</span><input name="min_units" type="number" inputMode="numeric" min={1} max={500} /></label>
            <label className="field"><span>Rental price of at least</span><input name="min_subtotal" inputMode="decimal" /></label>
            <label className="field"><span>Category (optional)</span><select name="category" defaultValue=""><option value="">Any</option>{b.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
            <label className="field"><span>Uses in all (optional)</span><input name="max_uses" type="number" inputMode="numeric" min={1} /></label>
          </div>
          <label className="check"><input type="checkbox" name="first_rental" /> <span>First rental only</span></label>
        </Do>
      </> : null}
    </>
  );
}
