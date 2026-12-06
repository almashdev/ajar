'use client';
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { payWithAirwallex } from '@almash/kit/payments/airwallex-browser';
import { settlePayment } from '@/server/actions/pay';

// The card form: Airwallex's Drop-in (card, Apple Pay, Google Pay) in a dialog that opens when the person presses Pay.
// Card numbers never reach this site. After the card is confirmed the server reads the payment from Airwallex again and
// books the rental. `setup`: the card is only saved (cash at pickup), and the button says so.
export function AirwallexCard({ checkoutToken, token, total, setup = false }: { checkoutToken: string; token: string; total: string; setup?: boolean }) {
  const router = useRouter();
  const session = useRef(checkoutToken);
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  async function pay() {
    setBusy(true); setMsg('');
    const r = await payWithAirwallex(session.current, { brand: 'Ajar', color: '#1F6F57' }).catch(() => ({ ok: false, error: 'The payment window did not load. Check your connection and try again.' }));
    if (!r.ok) { setBusy(false); setMsg(r.error ?? 'The card was not accepted. Try another card.'); return; }
    const done = await settlePayment(token);
    setBusy(false);
    if (done.ok) router.refresh(); else setMsg(done.message ?? 'The payment could not be confirmed.');
  }
  return (
    <div className="stack" translate="no">
      <p className="small muted" data-testid="airwallex-card">Your card details open in our payment provider's secure window when you press the button.</p>
      <p className="note bad" role="alert" hidden={!msg}>{msg}</p>
      <button type="button" className="btn btn--primary amber" disabled={busy} onClick={() => void pay()}>{busy ? (setup ? 'Saving' : 'Paying') : setup ? 'Save card and book' : `Pay ${total}`}</button>
    </div>
  );
}
