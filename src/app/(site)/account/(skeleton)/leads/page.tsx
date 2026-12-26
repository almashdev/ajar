import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { Form } from '@/features/forms/Form';
import { api } from '@/lib/db/repo';
import { dayRange, money, plural, when, perDay } from '@/lib/format';
import { requireAccount } from '@/server/account';
import { answerLead, chainDo, decideOffer, finishItem } from '@/server/actions/sourcing';
import { answerRequest, offerRequest } from '@/server/actions/request';
import { earnWord, minutesWord, nextLine, offerWord, STATE, stepWord, INTEREST, TO_ME, type Ask, type Chain, type LeadsRead } from '@/features/leads/leads';

// REQ-105 and REQ-031: every request for a lister's or a shop's items in one list with one-tap answers, what it could earn
// and the items to finish; and for a renter each request with every step of who was asked, which the renter can stop.
export const metadata = privateMeta('Leads');
export const dynamic = 'force-dynamic';
const H = ({ v }: { v: Record<string, string> }) => <>{Object.entries(v).map(([k, x]) => <input key={k} type="hidden" name={k} value={x} />)}</>;
function Answers({ x }: { x: Ask }) {
  const ask = x.kind === 'ask', act = ask ? answerLead : answerRequest;
  return (
    <div className="stack">
      <div className="row">
        <Form action={act} submit="Yes" variant="sm" className="" testId="lead-yes"><H v={{ id: x.id, action: ask ? 'yes' : 'accept' }} /></Form>
        <Form action={act} submit="Not available" variant="ghost sm" className=""><H v={{ id: x.id, action: ask ? 'no' : 'decline' }} /></Form>
      </div>
      <details><summary>Suggest a price or other days</summary>
        <Form action={ask ? answerLead : offerRequest} submit="Send my offer" variant="sm" testId="lead-offer"><H v={{ id: x.id, ...(ask ? { action: 'offer' } : {}) }} />
          <label className="field"><span>Price for all the days ($)</span><input name="price" inputMode="decimal" /></label>
          <div className="grid2"><label className="field"><span>First day</span><input type="date" name="start" defaultValue={x.start_date} /></label><label className="field"><span>Last day</span><input type="date" name="end" defaultValue={x.end_date} /></label></div>
          <label className="field"><span>Note to the renter (optional)</span><input name="note" maxLength={2000} /><small>Phone numbers and emails are hidden.</small></label></Form></details>
    </div>
  );
}
function Mine({ c }: { c: Chain }) {
  const line = nextLine(c);
  return (
    <li data-testid="chain" data-state={c.state}>
      <small>{when(c.created_at)} · {STATE[c.state]}</small>
      <strong>{c.title}</strong>
      <span className="small muted">{dayRange(c.start_date, c.end_date)}</span>
      <ol className="chain-steps small">{c.steps.map((s) => (
        <li key={s.id}>{s.request_id ? <Link href={`/account/requests/${s.request_id}`}>{s.title}</Link> : s.shop ? <Link href={`/shops/${s.shop}`}>{s.title}</Link> : s.title}: {stepWord(s)}{s.note ? `. “${s.note}”` : ''}
          {s.item_id && s.status === 'talking' ? <div className="stack"><p style={{ margin: 0 }}><b>Their offer: {offerWord(s)}</b></p><div className="row">
            <Form action={decideOffer} submit="Accept" variant="sm" className=""><H v={{ id: s.id, accept: 'true' }} /></Form>
            <Form action={decideOffer} submit="No, ask the next one" variant="ghost sm" className=""><H v={{ id: s.id, accept: 'false' }} /></Form></div></div> : null}
          {s.item_id && s.status === 'answered' && s.shop ? <> Our team finishes the booking with you and confirms the pickup.</> : null}</li>))}</ol>
      {c.price ? <div className="note stack"><p style={{ margin: 0 }}>The next nearest is <Link href={`/listing/${c.price.slug}`}>{c.price.title}</Link> at {perDay(c.price.cents, c.price.category_id, c.price.currency)}. Your first choice was {money(c.price.was_cents, c.price.currency)}. May we ask it?</p><div className="row">
        <Form action={chainDo} submit="Yes, ask it" variant="sm" className="" testId="price-yes"><H v={{ chain_id: c.chain_id, do: 'price_yes' }} /></Form>
        <Form action={chainDo} submit="No, stop here" variant="ghost sm" className=""><H v={{ chain_id: c.chain_id, do: 'price_no' }} /></Form></div></div> : null}
      {line ? <span className="small muted">{line}</span> : null}
      {c.open ? <div className="row">
        {c.passing && !c.stopped && c.state !== 'ended' ? <Form action={chainDo} submit="Stop asking others" variant="ghost sm" className="" testId="chain-stop"><H v={{ chain_id: c.chain_id, do: 'stop' }} /></Form> : null}
        <Form action={chainDo} submit="Cancel my request" variant="ghost sm" className="" confirm="Cancel this request?"><H v={{ chain_id: c.chain_id, do: 'cancel' }} /></Form></div> : null}
    </li>
  );
}
export default async function Leads() {
  const a = await requireAccount('/account/leads');
  const l = await api<LeadsRead>('leads_mine', { account_id: a.id }), s = l.summary, lister = l.to_me.length > 0 || l.finish.length > 0 || !!l.business;
  return (
    <div className="wrap narrow acct-page">
      <h1>Leads</h1>
      {l.business ? <p className="muted">{l.business.name}: {plural(l.business.items, 'kind')} of item on Ajar. Requests are free and come straight to this page.</p> : null}
      {lister ? <>
        <dl className="kv" data-testid="leads-summary"><dt>Waiting for you</dt><dd>{s.waiting}</dd><dt>They could earn you</dt><dd>{!s.waiting ? 'Nothing is waiting' : s.could_earn_cents ? earnWord(s.could_earn_cents, s.about, s.currency) : 'Your price decides'}</dd><dt>You said yes to</dt><dd>{s.answered}</dd><dt>Your usual answer time</dt><dd>{minutesWord(s.minutes)}</dd></dl>
        <p className="small muted">New requests come by email and as a phone alert in the app. <Link href="/account/notifications">Choose your alerts</Link>. The first yes wins, so answer soon.</p></> : null}
      {lister || !l.from_me.length ? <><h2>Requests for your items</h2>
      {l.to_me.length ? <ul className="updates" data-testid="leads-to-me">{l.to_me.map((x) => { const e = earnWord(x.earn_cents, x.about, s.currency); return (
        <li key={x.id}><small>{when(x.created_at)} · {TO_ME[x.status] ?? x.status}</small>
          <strong>{x.request_id ? <Link href={`/account/requests/${x.request_id}`}>{x.title}</Link> : x.title}</strong>
          <span className="small muted">{x.renter_first}, {dayRange(x.start_date, x.end_date)}{e ? `, ${x.about ? 'similar items earn ' : 'you earn '}${e}` : ''}{x.message ? `: ${x.message}` : ''}</span>
          {x.can_answer ? <Answers x={x} /> : null}
        </li>); })}</ul> : <p className="muted">No requests yet. They appear here as soon as a renter asks.</p>}</> : null}
      {l.interest.length ? <><h2>Interest in your items</h2><p className="small muted">No request yet. We do not say who it was.</p>
        <ul className="updates" data-testid="leads-interest">{l.interest.slice(0, 20).map((x) => <li key={x.id}><small>{when(x.at)} · {INTEREST[x.stage]}</small><strong>{x.item}</strong></li>)}</ul></> : null}
      {l.finish.length ? <><h2>Items to finish</h2><p className="small muted">With a price and photos, renters can book an item right away.</p>
        <ul className="updates" data-testid="leads-finish">{l.finish.slice(0, 20).map((f) => <li key={f.item_id ?? f.listing_id}><strong>{f.title}</strong>{f.needs.length ? <span className="small muted">Still needs: {f.needs.map((n) => n.replace(/ \(.*\)$/, '').toLowerCase()).join(', ')}</span> : null}
          {f.listing_id ? <span className="row"><Link className="btn btn--ghost btn--sm ghost sm" href={`/account/listings/${f.listing_id}`}>Finish it</Link></span> : <Form action={finishItem} submit="Add price and photos" variant="ghost sm" className="" testId="finish-item"><H v={{ item_id: f.item_id ?? '' }} /></Form>}</li>)}</ul></> : null}
      <h2>What you asked for</h2>
      {l.from_me.length ? <ul className="updates" data-testid="leads-from-me">{l.from_me.map((c) => <Mine key={c.chain_id} c={c} />)}</ul> : <p className="muted">Nothing yet. <Link href="/rent">Find something to rent</Link>.</p>}
    </div>
  );
}
