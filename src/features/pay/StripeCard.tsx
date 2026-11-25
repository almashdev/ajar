'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { payWithHelcim } from '@almash/kit/payments/helcim-browser';
import { settlePayment } from '@/server/actions/pay';

// The card form of the card processor: Stripe's Payment Element (in Stripe's own frame), or Helcim's card window
// (HelcimPay.js, opened when the person presses Pay). Card numbers never reach this site either way. Loaded only on the
// pay page. After the card is confirmed the server reads the payment from the processor again and books the rental.
interface StripeLike { elements(o: { clientSecret: string; appearance?: unknown }): { create(kind: 'payment'): { mount(el: HTMLElement): void }; }; confirmPayment(o: { elements: unknown; redirect: 'if_required'; confirmParams: { return_url: string } }): Promise<{ error?: { message?: string } }>; confirmSetup(o: { elements: unknown; redirect: 'if_required'; confirmParams: { return_url: string } }): Promise<{ error?: { message?: string } }> }
/** `setup`: the card is only saved (cash at pickup), the button says so and Stripe confirms a setup, not a payment. */
export function StripeCard({ publishableKey, clientSecret, token, total, nonce, setup = false, provider = 'stripe' }: { publishableKey: string; clientSecret: string; token: string; total: string; nonce?: string; setup?: boolean; provider?: 'stripe' | 'helcim' }) {
  if (provider === 'helcim') return <HelcimCard checkoutToken={clientSecret} token={token} total={total} setup={setup} />;
  return <StripeBox publishableKey={publishableKey} clientSecret={clientSecret} token={token} total={total} nonce={nonce} setup={setup} />;
}

/** Helcim: the card form opens in Helcim's own window; its answer is checked on our server before the link settles. */
function HelcimCard({ checkoutToken, token, total, setup }: { checkoutToken: string; token: string; total: string; setup: boolean }) {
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
      <button type="button" className="btn amber" disabled={busy} onClick={() => void pay()}>{busy ? (setup ? 'Saving' : 'Paying') : setup ? 'Save card and book' : `Pay ${total}`}</button>
    </div>
  );
}

function StripeBox({ publishableKey, clientSecret, token, total, nonce, setup }: { publishableKey: string; clientSecret: string; token: string; total: string; nonce?: string; setup: boolean }) {
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const stripe = useRef<StripeLike | null>(null), elements = useRef<unknown>(null);
  const [ready, setReady] = useState(false), [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  useEffect(() => {
    const s = document.createElement('script');
    s.src = 'https://js.stripe.com/v3'; s.async = true; if (nonce) s.nonce = nonce;
    s.onload = () => {
      const make = (window as unknown as { Stripe?: (k: string) => StripeLike }).Stripe;
      if (!make || !box.current) { setMsg('The card form did not load. Reload the page.'); return; }
      stripe.current = make(publishableKey);
      const el = stripe.current.elements({ clientSecret, appearance: { theme: 'stripe', variables: { colorPrimary: '#12322B', borderRadius: '12px' } } });
      elements.current = el; el.create('payment').mount(box.current); setReady(true);
    };
    s.onerror = () => setMsg('The card form did not load. Check your connection and reload the page.');
    document.head.appendChild(s);
    return () => { s.remove(); };
  }, [publishableKey, clientSecret, nonce]);
  async function pay() {
    if (!stripe.current || !elements.current) return;
    setBusy(true); setMsg('');
    const r = await stripe.current[setup ? 'confirmSetup' : 'confirmPayment']({ elements: elements.current, redirect: 'if_required', confirmParams: { return_url: `${location.origin}/pay/${token}?back=1` } });
    if (r.error) { setBusy(false); setMsg(r.error.message ?? 'The card was not accepted. Try another card.'); return; }
    const done = await settlePayment(token);
    setBusy(false);
    if (done.ok) router.refresh(); else setMsg(done.message ?? 'The payment could not be confirmed.');
  }
  return (
    <div className="stack" translate="no">
      <div ref={box} data-testid="card-frame" />
      <p className="note bad" role="alert" hidden={!msg}>{msg}</p>
      <button type="button" className="btn amber" disabled={!ready || busy} onClick={() => void pay()}>{busy ? (setup ? 'Saving' : 'Paying') : setup ? 'Save card and book' : `Pay ${total}`}</button>
    </div>
  );
}
