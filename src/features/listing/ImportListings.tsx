'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useUploads } from '@almash/kit/uploads';
import { importListings, type ImportResult } from '@/server/actions/listing';
import { Picker } from '@/features/uploads/parts';
import { queueOf } from '@/features/uploads/queue';

// Two ways to add many items: a spreadsheet (a file, or cells pasted from one), or photos with one draft for each.
export function ImportListings({ max, sample, categories }: { max: number; sample: string; categories: string[] }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<ImportResult | null>(null);
  async function sheet() {
    setBusy(true); setRes(null);
    try { setRes(await importListings(text)); } catch { setRes({ ok: false, message: 'That did not work. Check your connection and try again.' }); }
    setBusy(false);
  }
  // each photo becomes a draft on the server; its line, with the link, stays here once it has left the queue
  const box = useUploads(queueOf('member')), [drafts, setDrafts] = useState<Array<{ id: string; title: string }>>([]);
  useEffect(() => {
    const take = () => {
      const done = box.group('import').filter((j) => j.state === 'done');
      if (!done.length) return;
      setDrafts((o) => [...o, ...done.map((j) => ({ id: String(j.result?.id), title: String(j.result?.title) })).filter((d) => !o.some((x) => x.id === d.id))]);
      for (const j of done) box.remove(j.id);
    };
    queueMicrotask(take);   // those that arrived while the lister was on another page
    return box.on(take);
  }, [box]);
  return (
    <div className="stack" data-testid="import-listings">
      <section className="card stack" aria-labelledby="imp-s">
        <h2 id="imp-s" style={{ marginTop: 0 }}>From a spreadsheet</h2>
        <p className="small"><a href={`data:text/csv;charset=utf-8,${encodeURIComponent(sample)}`} download="ajar-items.csv">Download a sample file</a>, fill one line per item, then choose it here or paste the cells.</p>
        <label className="field"><span>CSV file</span><input type="file" accept=".csv,text/csv,text/plain" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText((await f.text()).slice(0, 400_000)); e.target.value = ''; }} data-testid="import-file" /></label>
        <label className="field"><span>Or paste the cells, with the column names on the first line</span><textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={'title\tcategory\tprice_day'} data-testid="import-text" /></label>
        <details><summary>Column names and categories</summary><p className="small">Columns: title (needed), description, category, condition (new, like new, good, well used), area, price_day, price_week, price_month, min_days, units, rules, pickup_postal.</p><p className="small">Categories: {categories.join(', ')}.</p></details>
        <div><button type="button" className="btn btn--primary" disabled={busy || !text.trim()} title={busy ? 'One moment: this is still working.' : !text.trim() ? 'Choose a file or paste the cells first.' : undefined} onClick={() => void sheet()} data-testid="import-go">{busy ? 'Adding' : 'Add these items'}</button></div>
      </section>
      <section className="card stack" aria-labelledby="imp-p">
        <h2 id="imp-p" style={{ marginTop: 0 }}>From photos</h2>
        <Picker box={box} group="import" sender="draft" label={`One draft for each photo, up to ${max} at a time`} hint="A file named cordless-drill.jpg gives the draft that title. You add the rest later, and you can carry on while they are sent." max={max} testId="import-photos" />
      </section>
      <div aria-live="polite" data-testid="import-result">
        {drafts.length ? <div className="card stack"><p className="note ok">{drafts.length} {drafts.length === 1 ? 'draft' : 'drafts'} added.</p><ul className="files">{drafts.map((d) => <li key={d.id}><Link href={`/account/listings/${d.id}`}>{d.title || 'New item'}</Link></li>)}</ul></div> : null}
        {res ? <div className="card stack">
          <p className={`note ${res.ok ? 'ok' : 'bad'}`}>{res.message ?? `${res.added} ${res.added === 1 ? 'draft' : 'drafts'} added.`}{res.unknown?.length ? ` These columns were not used: ${res.unknown.join(', ')}.` : ''}</p>
          {res.rows?.length ? <ul className="files">{res.rows.map((r) => <li key={r.row}>{r.id ? <Link href={`/account/listings/${r.id}`}>{r.title || `Item ${r.row}`}</Link> : <span>{r.title || `Line ${r.row}`}</span>}{r.error ? <span className="small bad"> {r.error}</span> : null}</li>)}</ul> : null}
        </div> : null}
      </div>
    </div>
  );
}
