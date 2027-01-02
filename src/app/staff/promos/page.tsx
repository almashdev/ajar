import '@almash/kit/greetings/greetings.css';
import Link from 'next/link';
import { GreetingsAdmin } from '@almash/kit/greetings';
import type { GreetingList } from '@almash/kit/greetings/model';
import { asStaff, mayChange, requireStaff } from '@/server/staff';
import { saveGreeting } from '@/server/actions/greetings';
import { PromoMailDesk, type PromoMails } from '@/features/staff/PromoMails';
import { Do, Table } from '@/features/staff/ui';
import { boot } from '@/server/site';
import { holidaysAhead } from '@/lib/holidays-ahead';
import { day, money } from '@/lib/format';

// Promo codes (row 100): Marketing and Admin make codes with rules and stop them; everyone sees how they are used.
// Ajar pays every discount; the ledger books it to Promotions and goodwill credit.
type Row = { code: string; kind: 'percent' | 'flat' | 'fee_percent'; value: number; label: string | null; active: boolean; expires_at: string | null; starts_at: string | null; min_days: number | null; announce: boolean; min_units: number | null;
  min_subtotal_cents: number | null; category_id: string | null; max_uses: number | null; max_off_cents: number | null; uses: number; first_rental: boolean; discount_cents: number };
const what = (r: Row) => r.kind === 'flat' ? `${money(r.value)} off` : r.kind === 'percent' ? `${r.value}% off` : `${r.value}% off the service fee`;
const rules = (r: Row) => [r.max_off_cents ? `up to ${money(r.max_off_cents)}` : '', r.min_days ? `${r.min_days}+ days` : '', r.min_units ? `${r.min_units}+ items` : '', r.min_subtotal_cents ? `${money(r.min_subtotal_cents)}+` : '', r.category_id ?? '', r.first_rental ? 'first rental' : '',
  r.starts_at ? `from ${day(r.starts_at)}` : '', r.expires_at ? `until ${day(r.expires_at)}` : '', r.announce ? 'on the home page' : ''].filter(Boolean).join(', ') || 'None';
const tabs = (on: 'codes' | 'greetings' | 'mails', mails: boolean) => <ul className="chips">{([['codes', '/staff/promos', 'Codes'], ['greetings', '/staff/promos?view=greetings', 'Holiday greetings'], ...(mails ? [['mails', '/staff/promos?view=mails', 'Email everybody']] : [])] as const).map(([k, h, l]) => <li key={k}><Link href={h!} aria-current={k === on ? 'page' : undefined}>{l}</Link></li>)}</ul>;
/** The email of each holiday with its gift (REQ-132). An Admin changes it; the other desks read it. */
async function Greetings({ admin, mails, said }: { admin: boolean; mails: boolean; said: string }) {
  const [d, write] = await Promise.all([asStaff<GreetingList & { address: boolean }>('staff_read', 'greetings'), mayChange('content')]);
  return (
    <>
      <h1>Promo codes</h1>
      {tabs('greetings', mails)}
      {said === 'saved' ? <p className="note ok" role="status">Saved.</p> : said ? <p className="note bad" role="alert">{said === 'percent' ? 'Use a whole percent, for example 5.' : 'Not saved. Check the numbers, and move a day by 7 days at most, not into the past.'}</p> : null}
      {d.address ? null : <p className="muted">Nothing is sent yet: {admin ? <>write our mailing address in <Link href="/admin/settings">Settings</Link> first.</> : 'an Admin first writes our mailing address in Settings.'}</p>}
      <GreetingsAdmin data={d} save={admin && write ? saveGreeting : undefined} />
    </>
  );
}
export default async function Promos({ searchParams }: { searchParams: Promise<{ view?: string; said?: string }> }) {
  const s = await requireStaff('/staff/promos'), q = await searchParams;
  const edit = s.role === 'admin' || s.role === 'marketing';
  if (q.view === 'mails' && edit) return <><h1>Promo codes</h1>{tabs('mails', true)}<PromoMailDesk d={await asStaff<PromoMails>('staff_read', 'promo_mails')} /></>;
  if (q.view === 'greetings') return <Greetings admin={s.role === 'admin'} mails={edit} said={q.said ?? ''} />;
  const [r, b] = await Promise.all([asStaff<{ rows: Row[]; game: { issued: number; used: number } }>('staff_read', 'promos'), boot()]);
  const holidays = holidaysAhead(new Date()), made = new Set(r.rows.map((x) => x.code));
  return (
    <>
      <h1>Promo codes</h1>
      {tabs('codes', edit)}
      <p className="muted">Ajar pays the discount; listers get their full share. Game prizes: {r.game.issued} sent, {r.game.used} used.</p>
      <Table label="Promo codes" empty="No codes yet." head={['Code', 'Gives', 'Rules', 'Used', 'Given away', ...(edit ? ['Stop'] : [])]} rows={r.rows.map((x) => [<strong key="c">{x.code}{x.active ? '' : ' (stopped)'}</strong>, what(x), rules(x),
        `${x.uses}${x.max_uses ? ` of ${x.max_uses}` : ''}`, money(x.discount_cents), ...(edit && x.active ? [<Do key="s" name="promo_save" values={{ code: x.code, action: 'stop' }} label="Stop" done="Stopped." />] : edit ? [''] : [])])} />
      {edit ? <>
        <h2>Make a code</h2>
        <Do name="promo_save" label="Make the code" done="Made. It works on the rent form now.">
          <div className="grid2">
            <label className="field"><span>Code</span><input name="code" required pattern="[A-Za-z0-9\-]{4,24}" placeholder="SPRING15" /></label>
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
          <label className="check"><input type="checkbox" name="announce" /> <span>Show it on the home page while it runs (needs a last day)</span></label>
        </Do>
        <h2>Holidays ahead</h2>
        <p className="muted">Plan a code now. It starts and stops by itself, and shows on the home page while it runs. Nothing goes out until you make it.</p>
        {holidays.map((h) => <details className="fold" key={h.code}><summary>{h.name}, {day(h.date)}{made.has(h.code) ? ' (made)' : ''}</summary>
          {made.has(h.code) ? <p className="small muted">{h.code} is in the list above.</p> : <Do name="promo_save" values={{ kind: 'percent', announce: 'true' }} label={`Plan ${h.code}`} done="Planned. It starts on its first day.">
            <div className="grid2">
              <label className="field"><span>Code</span><input name="code" required pattern="[A-Za-z0-9\-]{4,24}" defaultValue={h.code} /></label>
              <label className="field"><span>Percent off the rental</span><input name="value" required inputMode="decimal" defaultValue="10" /></label>
              <label className="field"><span>First day</span><input name="starts" type="date" required defaultValue={h.from} /></label>
              <label className="field"><span>Last day</span><input name="expires" type="date" required defaultValue={h.to} /></label>
              <label className="field"><span>Text renters see</span><input name="label" maxLength={120} required defaultValue={`${h.name} rentals`} /></label>
              <label className="field"><span>Uses in all</span><input name="max_uses" type="number" inputMode="numeric" min={1} required defaultValue={100} /></label>
            </div></Do>}</details>)}
      </> : null}
    </>
  );
}
