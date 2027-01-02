import Link from 'next/link';
import { notFound } from 'next/navigation';
import { GoodToGo } from '@almash/kit/ready';
import { Form } from '@/features/forms/Form';
import { Do } from '@/features/staff/ui';
import { QUOTE_FIELDS, quoteRows, type QuoteView } from '@/features/staff/quote';
import { dayRange, money, when } from '@/lib/format';
import { said } from '@/lib/db/repo';
import { saveQuote } from '@/server/actions/staff';
import { asStaff, mayChange, requireStaff } from '@/server/staff';

// A request becomes a quote in one step: fill what you know, see what the renter gets and what is missing, then send it or keep a draft.
export default async function Quote({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  await requireStaff(`/staff/requests/${id}/quote`);
  const typed = Object.fromEntries(QUOTE_FIELDS.filter((k) => sp[k] !== undefined).map((k) => [k, String(sp[k]).slice(0, 2000)]));
  const [write, r] = await Promise.all([mayChange('rentals'), asStaff<QuoteView>('staff_read', 'request_quote', { id, ...typed }).catch((e: unknown) => said(e))]);
  const back = <p><Link href={`/staff/requests/${id}`}>Back to the request</Link></p>;
  if (typeof r === 'string') return <>{back}<h1>Make a quote</h1><p className="note bad" role="alert">{r}</p></>;
  const q = r;
  const f = q.form, bad = q.quote.problem, ready = q.lines.every((l) => l.done || l.optional);
  const values = { id, start: f.start, end: f.end, price: f.price ?? '', note: f.note ?? '', agreed: f.agreed ?? '' };
  return (
    <>
      {back}
      <h1>{q.again ? 'Change the quote' : 'Make a quote'} for {q.number}</h1>
      <p className="muted">{q.title}. Asked for {dayRange(q.asked.start_date, q.asked.end_date)}, {money(q.asked.rental_cents, q.asked.currency)} for the rental, {money(q.asked.total_cents, q.asked.currency)} in all.{q.saved_at ? ` Your draft was saved ${when(q.saved_at)}` : ''}</p>
      <div className="grid2" style={{ alignItems: 'start' }}>
        <form className="card form" method="get" data-testid="quote-form"><h2 style={{ marginTop: 0 }}>1. Fill what you know</h2>
          {q.hourly ? <p className="small">It rents by the hour, so the time stays as asked. Another time is a new request.</p> : <div className="grid2"><label className="field"><span>First day</span><input type="date" name="start" defaultValue={f.start} /></label><label className="field"><span>Last day</span><input type="date" name="end" defaultValue={f.end} /></label></div>}
          <label className="field"><span>Price for the whole rental, before fees</span><input type="number" inputMode="decimal" name="price" min="1" step="0.01" defaultValue={f.price ?? ''} /><small>Empty keeps the listing&apos;s own price.</small></label>
          <label className="field"><span>Message to the renter (optional)</span><textarea name="note" maxLength={2000} defaultValue={f.note ?? ''} /></label>
          <label className="field"><span>Who agreed for the lister, and how</span><input type="text" name="agreed" maxLength={300} defaultValue={f.agreed ?? ''} /><small>For example: the lister said yes on the phone today. Only our team reads it.</small></label>
          <div className="row"><button className="btn btn--primary btn--sm sm">See the quote</button></div></form>
        <div className="stack">
          <section className="card stack" aria-labelledby="qp" data-testid="quote-preview"><h2 id="qp" style={{ margin: 0 }}>2. What the renter gets</h2>
            {bad ? <p className="note bad" role="alert">{bad}</p> : <dl className="kv">{quoteRows(q).map(([k, x]) => <div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd>{x}</dd></div>)}</dl>}
            {!bad && f.note ? <p className="small" style={{ whiteSpace: 'pre-line' }}>{f.note}</p> : null}</section>
          <GoodToGo lines={q.lines} what="the quote" />
          {write ? <div className="card stack"><h2 style={{ margin: 0 }}>3. Send it, or keep it for later</h2>
            {ready ? <Do name="request_offer" values={values} label={q.again ? 'Send the new quote' : 'Send the quote'} confirm="Email this quote to the renter and tell the lister?" /> : <p className="small muted">It can be sent once the lines above are done. Press See the quote after you filled them.</p>}
            <Form action={saveQuote} submit="Save as a draft" variant="ghost sm" className="">{Object.entries({ ...values, draft_id: q.draft_id ?? '', title: `${q.number}: ${q.title}` }).map(([k, x]) => <input key={k} type="hidden" name={k} value={x} />)}</Form>
            <p className="small muted">A draft keeps what you see here, also when something is missing. Only you see it.</p></div> : null}
        </div>
      </div>
    </>
  );
}
