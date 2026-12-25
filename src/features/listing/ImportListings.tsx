'use client';
import Link from 'next/link';
import { useState } from 'react';
import { importListings, startFromPhoto, type ImportResult } from '@/server/actions/listing';
import { resizePhoto } from './resize';

// Two ways to add many items: a spreadsheet (a file, or cells pasted from one), or photos with one draft for each.
export function ImportListings({ max, sample, categories }: { max: number; sample: string; categories: string[] }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState('');
  const [res, setRes] = useState<ImportResult | null>(null);
  async function sheet() {
    setBusy('Adding'); setRes(null);
    try { setRes(await importListings(text)); } catch { setRes({ ok: false, message: 'That did not work. Check your connection and try again.' }); }
    setBusy('');
  }
  async function photos(files: FileList | null) {
    const list = Array.from(files ?? []).slice(0, max);
    if (!list.length) return;
    setRes(null);
    const rows: NonNullable<ImportResult['rows']> = [];
    for (const [i, file] of list.entries()) {
      setBusy(`Adding ${i + 1} of ${list.length}`);
      try {
        const d = await startFromPhoto(file.name);
        if (!d.ok || !d.id) { rows.push({ row: i + 1, ok: false, title: file.name, error: d.message ?? 'Not added.' }); if (d.stop) break; continue; }
        const up = await fetch(`/api/upload?listing=${d.id}`, { method: 'POST', body: await resizePhoto(file), headers: { 'content-type': 'application/octet-stream' } });
        const j = (await up.json().catch(() => ({ ok: false }))) as { ok: boolean; message?: string };
        rows.push({ row: i + 1, ok: true, id: d.id, title: d.title || file.name, error: j.ok ? undefined : `The photo was not saved: ${j.message ?? 'try it again on the listing.'}` });
      } catch { rows.push({ row: i + 1, ok: false, title: file.name, error: 'The upload did not finish. Add this one again.' }); }
    }
    setBusy(''); setRes({ ok: true, added: rows.filter((r) => r.ok).length, rows });
  }
  return (
    <div className="stack" data-testid="import-listings">
      <section className="card stack" aria-labelledby="imp-s">
        <h2 id="imp-s" style={{ marginTop: 0 }}>From a spreadsheet</h2>
        <p className="small"><a href={`data:text/csv;charset=utf-8,${encodeURIComponent(sample)}`} download="ajar-items.csv">Download a sample file</a>, fill one line per item, then choose it here or paste the cells.</p>
        <label className="field"><span>CSV file</span><input type="file" accept=".csv,text/csv,text/plain" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText((await f.text()).slice(0, 400_000)); e.target.value = ''; }} data-testid="import-file" /></label>
        <label className="field"><span>Or paste the cells, with the column names on the first line</span><textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={'title\tcategory\tprice_day'} data-testid="import-text" /></label>
        <details><summary>Column names and categories</summary><p className="small">Columns: title (needed), description, category, condition (new, like new, good, well used), area, price_day, price_week, price_month, min_days, units, rules, pickup_postal.</p><p className="small">Categories: {categories.join(', ')}.</p></details>
        <div><button type="button" className="btn btn--primary" disabled={!!busy || !text.trim()} title={busy ? 'One moment: this is still working.' : !text.trim() ? 'Choose a file or paste the cells first.' : undefined} onClick={() => void sheet()} data-testid="import-go">{busy === 'Adding' ? busy : 'Add these items'}</button></div>
      </section>
      <section className="card stack" aria-labelledby="imp-p">
        <h2 id="imp-p" style={{ marginTop: 0 }}>From photos</h2>
        <label className="field"><span>Choose photos: one draft for each, up to {max}</span><input type="file" accept="image/jpeg,image/png,image/*" multiple disabled={!!busy} onChange={(e) => { void photos(e.target.files); e.target.value = ''; }} data-testid="import-photos" /><small>A file named cordless-drill.jpg gives the draft that title. You add the rest later.</small></label>
      </section>
      <div aria-live="polite" data-testid="import-result">
        {busy && busy !== 'Adding' ? <p className="note">{busy}</p> : null}
        {res ? <div className="card stack">
          <p className={`note ${res.ok ? 'ok' : 'bad'}`}>{res.message ?? `${res.added} ${res.added === 1 ? 'draft' : 'drafts'} added.`}{res.unknown?.length ? ` These columns were not used: ${res.unknown.join(', ')}.` : ''}</p>
          {res.rows?.length ? <ul className="files">{res.rows.map((r) => <li key={r.row}>{r.id ? <Link href={`/account/listings/${r.id}`}>{r.title || `Item ${r.row}`}</Link> : <span>{r.title || `Line ${r.row}`}</span>}{r.error ? <span className="small bad"> {r.error}</span> : null}</li>)}</ul> : null}
        </div> : null}
      </div>
    </div>
  );
}
