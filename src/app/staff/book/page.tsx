import Link from 'next/link';
import { asStaff, requireStaff } from '@/server/staff';
import { said } from '@/lib/db/repo';
import { Do, Table } from '@/features/staff/ui';
import { Form } from '@/features/forms/Form';
import { bookNow, saveDraft } from '@/server/actions/staff';
import { dayRange, money, when, perDay } from '@/lib/format';
import { todayIso } from '@/lib/dates';

// Book it now (ported in shape from the reference platform's book-it-now): a renter asks by phone or chat, staff find
// the item and set up the rental in the renter's name. It waits for the renter to sign the terms and pay; nothing is
// booked until they do. A form can be saved as a draft, and days can be held for a renter who is deciding.
// Admin and Support book; Marketing may hold days (your default, confirm).
interface Found { slug: string; category_id: string | null; title: string; lister: string; price_day_cents: number; rent_mode: string; units: number }
interface Draft { id: string; title: string; data: Record<string, string>; updated_at: string }
interface Hold { id: string; title: string; slug: string; start_date: string; end_date: string; units: number; note: string; expires_at: string; by: string | null }
export default async function Book({ searchParams }: { searchParams: Promise<{ q?: string; draft?: string; saved?: string; slug?: string }> }) {
  const [sp, staff] = await Promise.all([searchParams, requireStaff('/staff/book')]);
  const may = staff.role === 'admin' || staff.role === 'support';
  let found: Found[] = [], drafts: Draft[] = [], holds: Hold[] = [], problem = '';
  try { [found, drafts, holds] = await Promise.all([asStaff<Found[]>('staff_read', 'book_search', { q: sp.q ?? '' }), asStaff<Draft[]>('staff_read', 'drafts', { kind: 'book_now' }), asStaff<Hold[]>('staff_read', 'holds')]); } catch (e) { problem = said(e); }
  const d = drafts.find((x) => x.id === sp.draft)?.data ?? {};
  const v = (k: string) => d[k] ?? (k === 'slug' ? sp.slug ?? '' : '');
  const today = todayIso();
  return (
    <>
      <h1>Book it now</h1>
      <p className="muted">For a renter who asks by phone or chat. Find the item, then set up the rental in their name. They get an email to sign the rental terms and pay; nothing is booked until they pay.</p>
      {problem ? <p className="note bad" role="alert">{problem}</p> : null}
      {sp.saved ? <p className="note ok" role="status">Draft saved. It is below whenever you come back.</p> : null}
      <form className="toolbar" method="get" action="/staff/book" role="search"><label className="field"><span>Find a live listing</span><input type="search" name="q" defaultValue={sp.q ?? ''} /></label><button className="btn btn--primary btn--sm sm">Search</button></form>
      <Table label="Listings" head={['Listing', 'Lister', 'Price', '']} empty="No live listing matches." rows={found.map((f) => [<Link key="l" href={`/listing/${f.slug}`}>{f.title}</Link>, f.lister,
        f.rent_mode === 'hourly' ? 'by the hour' : `${perDay(f.price_day_cents, f.category_id)}${f.units > 1 ? `, ${f.units} units` : ''}`, <Link key="c" className="btn btn--ghost btn--sm ghost sm" href={`/staff/book?slug=${f.slug}${sp.q ? `&q=${encodeURIComponent(sp.q)}` : ''}`}>Choose</Link>])} />
      {may ? (
        <div className="card" style={{ marginTop: 16, maxWidth: 640 }}>
          <h2 style={{ marginTop: 0 }}>The rental</h2>
          <Form action={bookNow} submit="Book it for the renter" testId="book-now" confirm="Set up this rental and email the renter to sign and pay?">
            {sp.draft ? <input type="hidden" name="draft_id" value={sp.draft} /> : null}
            <label className="field"><span>Listing address (the part after /listing/)</span><input type="text" name="slug" defaultValue={v('slug')} required /></label>
            <label className="field"><span>Renter email (their Ajar account)</span><input type="email" name="renter_email" defaultValue={v('renter_email')} required /></label>
            <div className="grid2"><label className="field"><span>First day</span><input type="date" name="start" min={today} defaultValue={v('start')} required /></label><label className="field"><span>Last day</span><input type="date" name="end" min={today} defaultValue={v('end')} /></label></div>
            <div className="grid2"><label className="field"><span>Units</span><input type="number" inputMode="numeric" name="units" min={1} max={99} defaultValue={v('units') || '1'} /></label><label className="field"><span>Price for the whole rental (CAD, optional)</span><input type="number" inputMode="decimal" name="price" min={1} step="0.01" defaultValue={v('price')} /><small>Empty: the listing's own price.</small></label></div>
            <details><summary className="small">An hourly rental</summary><div className="grid2"><label className="field"><span>Start time</span><input type="time" name="start_time" defaultValue={v('start_time')} /></label><label className="field"><span>Hours</span><input type="number" inputMode="numeric" name="hours" min={1} max={24} defaultValue={v('hours')} /></label></div></details>
            <label className="field"><span>Why you are booking for them (kept on the rental)</span><input type="text" name="reason" maxLength={500} defaultValue={v('reason')} required /></label>
            <label className="field"><span>Message to the lister (optional)</span><textarea name="message" maxLength={2000} defaultValue={v('message')} /></label>
          </Form>
          <details style={{ marginTop: 8 }}><summary className="small">Not ready? Save it as a draft</summary>
            <Form action={saveDraft} submit="Save draft" variant="ghost sm">{sp.draft ? <input type="hidden" name="draft_id" value={sp.draft} /> : null}
              <p className="small muted">Fill the form above first; the draft keeps what it says now.</p>
              {['slug', 'renter_email', 'start', 'end', 'reason'].map((k) => <label key={k} className="field"><span>{({ slug: 'Listing address', renter_email: 'Renter email', start: 'First day', end: 'Last day', reason: 'Why' } as Record<string, string>)[k]}</span><input type={k === 'start' || k === 'end' ? 'date' : 'text'} name={k} defaultValue={v(k)} /></label>)}
            </Form></details>
        </div>
      ) : <p className="note">Admin and Support book for renters. You can hold days below while a renter decides.</p>}
      <h2>My drafts</h2>
      <Table label="Drafts" head={['Draft', 'Saved', '']} empty="No drafts." rows={drafts.map((x) => [<Link key="d" href={`/staff/book?draft=${x.id}`}>{x.title || 'Draft'}</Link>, when(x.updated_at), <Do key="c" name="draft_close" values={{ id: x.id }} label="Close" variant="ghost sm" done="Closed." />])} />
      <h2>Hold days while a renter decides</h2>
      <div className="card" style={{ maxWidth: 640 }}><Do name="hold_set" label="Hold the days" done="Held. Nobody else can request those days until the hold ends.">
        <label className="field"><span>Listing address</span><input type="text" name="slug" defaultValue={v('slug')} required /></label>
        <div className="grid2"><label className="field"><span>First day</span><input type="date" name="start" min={today} required /></label><label className="field"><span>Last day</span><input type="date" name="end" min={today} /></label></div>
        <label className="field"><span>Note</span><input type="text" name="note" maxLength={150} /></label></Do></div>
      <Table label="Holds" head={['Listing', 'Days', 'Until', 'By', '']} empty="No days are held." rows={holds.map((h) => [<Link key="l" href={`/listing/${h.slug}`}>{h.title}</Link>, dayRange(h.start_date, h.end_date), when(h.expires_at), h.by ?? '',
        <Do key="r" name="hold_set" values={{ id: h.id, remove: 'true' }} label="Let go" variant="ghost sm" done="The days are available again." />])} />
    </>
  );
}
