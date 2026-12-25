'use client';
import { useState } from 'react';
import { suggestPrice, type Suggested } from '@/server/actions/listing';

// A starting price from the category model: what the item costs new, times what the category usually rents for. An estimate
// and labelled as one; the middle price of live listings in the category shows beside it when there are at least five.
const show = (c: number) => `$${(c / 100).toLocaleString('en-CA')}`;
export function PriceSuggest({ id, unit, onUse }: { id: string; /** day, or night for a stay */ unit: string; onUse: (v: { day: string; week: string; month: string }) => void }) {
  const [value, setValue] = useState('');
  const [s, setS] = useState<{ ok: boolean; message?: string; price?: Suggested } | null>(null);
  const [busy, setBusy] = useState(false);
  const p = s?.price;
  return (
    <details data-testid="price-suggest"><summary>Suggest a price</summary>
      <div className="stack" style={{ marginTop: 10 }}>
        <label className="field"><span>What it costs new (CAD)</span><input type="number" inputMode="decimal" min="10" step="1" value={value} onChange={(e) => setValue(e.target.value)} /></label>
        <div><button type="button" className="btn btn--ghost btn--sm ghost sm" disabled={busy || !value} title={busy ? 'One moment: this is still working.' : !value ? 'Write what it costs new first.' : undefined}
          onClick={async () => { setBusy(true); try { setS(await suggestPrice(id, value)); } catch { setS({ ok: false, message: 'That did not work. Try again.' }); } setBusy(false); }}>Show a price</button></div>
        <div aria-live="polite">
          {s && !s.ok ? <p className="note bad">{s.message}</p> : null}
          {p ? <div className="note stack">
            {p.day_cents ? <><p><strong>{show(p.day_cents)} a {unit}, {show(p.week_cents!)} a week, {show(p.month_cents!)} a month.</strong> An estimate for this category. You decide.</p>
              <div><button type="button" className="btn btn--primary btn--sm sm" onClick={() => onUse({ day: String(p.day_cents! / 100), week: String(p.week_cents! / 100), month: String(p.month_cents! / 100) })}>Use these prices</button></div></> : <p>There is no estimate for this category yet.</p>}
            {p.near ? <p className="small">The middle price of {p.near.count} live listings in this category is {show(p.near.day_cents)} a {unit}.</p> : null}
          </div> : null}
        </div>
      </div>
    </details>
  );
}
