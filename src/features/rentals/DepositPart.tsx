import { Form } from '@/features/forms/Form';
import { placeDeposit } from '@/server/actions/pay';
import { holdButtons, holdWords, type Hold } from './deposit';

/** The renter's deposit on the rental page: where it stands, and the buttons that place it (REQ-112). */
export function DepositPart({ id, hold, currency }: { id: string; hold: Hold; currency: string }) {
  const b = holdButtons(hold);
  return (
    <section className="card stack" id="deposit" data-testid="deposit" data-state={hold.state} aria-labelledby="dep-h" style={{ marginTop: 16 }}><h2 id="dep-h" style={{ marginTop: 0 }}>Deposit</h2>
      <p>{holdWords(hold, currency)}</p>
      {b.same || b.other ? <div className="row">
        {b.same ? <Form action={placeDeposit} submit={hold.refused ? 'Try my card again' : 'Place the deposit'} busyText="Asking your bank" className="" testId="deposit-same"><input type="hidden" name="id" value={id} /><input type="hidden" name="how" value="same" /></Form> : null}
        {b.other ? <Form action={placeDeposit} submit={hold.has_card ? 'Use another card' : 'Add a card'} busyText="Opening" variant={b.same ? 'ghost' : 'amber'} className="" testId="deposit-other"><input type="hidden" name="id" value={id} /><input type="hidden" name="how" value="other" /></Form> : null}</div> : null}
      {b.same || b.other ? <p className="small muted">A new card is also used for the later payments of your rentals.</p> : null}
    </section>
  );
}
