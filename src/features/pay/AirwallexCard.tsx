'use client';
import { useRouter } from 'next/navigation';
import { useAirwallexCard } from '@almash/kit/payments/airwallex-card';
import { cardFormTrouble, settlePayment } from '@/server/actions/pay';

// The card form: Airwallex's Drop-in (card, Apple Pay, Google Pay) in a dialog that opens when the person presses Pay.
// Card numbers never reach this site. After the card is confirmed the server reads the payment from Airwallex again and
// books the rental. `setup`: the card is only saved (cash at pickup), and the button says so.
export function AirwallexCard({ checkoutToken, token, total, setup = false, label = 'Save card and book' }: { checkoutToken: string; token: string; total: string; setup?: boolean; /** the words of the button when the card is only saved */ label?: string }) {
  const router = useRouter();
  // an old page or a card window that stays empty says so, with one button that loads the form again; staff hear of it once
  const card = useAirwallexCard({ token: checkoutToken, look: { brand: 'Ajar', color: '#1F6F57', onTrouble: (what) => cardFormTrouble(token, what) },
    settle: () => settlePayment(token), onPaid: () => router.refresh(), pay: setup ? label : `Pay ${total}`, paying: setup ? 'Saving' : 'Paying' });
  return (
    <div className="stack" translate="no">
      <p className="small muted" data-testid="airwallex-card">Your card details open in our payment provider's secure window when you press the button.</p>
      <p className="note bad" role="alert" hidden={!card.message}>{card.message}</p>
      <button type="button" className="btn btn--primary amber" disabled={card.busy} onClick={card.press}>{card.label}</button>
    </div>
  );
}
