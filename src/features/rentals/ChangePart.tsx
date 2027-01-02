import { DateField, DateRangeField } from '@almash/kit/ui/date-field';
import { Form } from '@/features/forms/Form';
import { changeAnswer, changePropose } from '@/server/actions/trust';
import { changeAsk, changeDays, changeLead, changeMoney, changeState, changeWho, changeYes, priceWords, type ChangePrice, type ChangeView } from './change';

/** A change to a booked rental: what waits for a yes, and the form to ask for one. The price shows first, then it is sent. */
export function ChangePart({ id, v, ask, price, problem, closed }: { id: string; v: ChangeView; ask: { start: string; end: string; price: string }; price: ChangePrice | null; problem: string; /** an Admin in the member's account never answers for them */ closed: boolean }) {
  const other = v.role === 'renter' ? 'lister' : 'renter', asked = !!(price || problem);
  return (
    <section className="card stack" id="change" data-testid="change" aria-labelledby="chg-h"><h2 id="chg-h" style={{ marginTop: 0 }}>Change the rental</h2>
      {v.list.length ? <ul className="thread">{v.list.map((x) => <li key={x.id}><small>{changeWho(x, v.role)} · {changeState(x)}</small>
        <p>{changeDays(x)}: {changeMoney(x, v.currency)}.</p>{x.note ? <p style={{ whiteSpace: 'pre-line' }}>{x.note}</p> : null}
        {x.can_answer && !closed ? <><p className="small">{changeYes(x)}</p><div className="row"><Form action={changeAnswer} submit="Yes, change it" className="" testId="change-yes"><input type="hidden" name="proposal_id" value={x.id} /><input type="hidden" name="accept" value="true" /></Form>
          <Form action={changeAnswer} submit="No, keep it as it is" variant="ghost" className="" testId="change-no"><input type="hidden" name="proposal_id" value={x.id} /><input type="hidden" name="accept" value="false" /></Form></div></> : null}
        {x.can_withdraw && !closed ? <Form action={changeAnswer} submit="Take it back" variant="ghost sm" className=""><input type="hidden" name="proposal_id" value={x.id} /><input type="hidden" name="accept" value="false" /></Form> : null}</li>)}</ul> : null}
      {v.can_ask && !closed ? <details className="act" open={asked}><summary className="btn btn--ghost ghost">{changeAsk(v)}</summary>
        <p className="small muted">{changeLead(v)}</p>
        <form className="form" method="get" action={`/account/requests/${id}#change`} data-testid="change-form">
          {v.hourly ? null : <div className="grid2">{v.out ? <><label className="field"><span>First day</span><input name="cs" value={v.start_date} readOnly /></label><label className="field"><span>Last day</span><DateField name="ce" min={v.start_date} defaultValue={ask.end || v.end_date} required /></label></>
            : <DateRangeField startName="cs" endName="ce" defaultStart={ask.start || v.start_date} defaultEnd={ask.end || v.end_date} required />}</div>}
          {v.role === 'lister' ? <label className="field"><span>Price for the whole rental, before fees (CAD, optional)</span><input type="number" name="cp" min="1" step="0.01" inputMode="decimal" defaultValue={ask.price} /><small>Empty keeps the agreed price a day.</small></label> : null}
          <div><button className="btn btn--ghost ghost">See the new price</button></div></form>
        {problem ? <p className="note bad" role="alert">{problem}</p> : null}
        {price ? <div className="note stack" style={{ marginTop: 12 }} data-testid="change-price"><p><strong>{priceWords(price, v.role)}</strong></p>
          <Form action={changePropose} submit={`Ask the ${other}`} busyText="Asking" testId="change-send"><input type="hidden" name="id" value={id} /><input type="hidden" name="start" value={price.start_date} /><input type="hidden" name="end" value={price.end_date} />{ask.price ? <input type="hidden" name="price" value={ask.price} /> : null}
            <label className="field"><span>Why, for the {other} (optional)</span><textarea name="note" maxLength={1000} /></label></Form></div> : null}
      </details> : null}
    </section>
  );
}
