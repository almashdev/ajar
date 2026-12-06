'use client';
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { payWithHelcim } from '@almash/kit/payments/helcim-browser';
import { settlePayment } from '@/server/actions/pay';

// The card form (owner rule 2026-11-24: cards run on Helcim only): Helcim's card window (HelcimPay.js, opened when the
// person presses Pay). Card numbers never reach this site. After the card is confirmed the server reads the payment from
// Helcim again and books the rental. `setup`: the card is only saved (cash at pickup), and the button says so.
/** Helcim: the card form opens in Helcim's own window; its answer is checked on our server before the link settles. */
export function HelcimCard({ checkoutToken, token, total, setup = false }: { checkoutToken: string; token: string; total: string; setup?: boolean }) {
  const router = useRouter();
  const session = useRef(checkoutToken);
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  async function pay() {
    setBusy(true); setMsg('');
    const r = await payWithHelcim(session.current).catch(() => ({ ok: false, error: 'The card window did not load. Check your connection and try again.', token: session.current }));
    session.current = r.token;
    if (!r.ok) { setBusy(false); setMsg(r.error ?? 'The card was not accepted. Try another card.'); return; }
    const done = await settlePayment(token);
    setBusy(false);
    if (done.ok) router.refresh(); else setMsg(done.message ?? 'The payment could not be confirmed.');
  }
  return (
    <div className="stack" translate="no">
      <p className="small muted" data-testid="helcim-card">Your card details open in our card processor's secure window when you press the button.</p>
      <p className="note bad" role="alert" hidden={!msg}>{msg}</p>
      <button type="button" className="btn btn--primary amber" disabled={busy} onClick={() => void pay()}>{busy ? (setup ? 'Saving' : 'Paying') : setup ? 'Save card and book' : `Pay ${total}`}</button>
    </div>
  );
}
