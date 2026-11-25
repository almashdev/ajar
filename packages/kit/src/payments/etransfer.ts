// The Interac e-Transfer fallback (reference platform hotfix 3650 and release 50): when cards are off, a pay page shows
// how to pay by e-Transfer instead of a card form: the business's e-Transfer email, the reference to put in the message
// and the exact amount. Pure, so every business renders the same facts in its own words and branding.
export interface ETransferFacts { email: string; reference: string; amountCents: number; currency?: string }
export interface ETransferSteps { email: string; message: string; amount: string; steps: string[] }

const money = (c: number, cur = 'CAD') => new Intl.NumberFormat('en-CA', { style: 'currency', currency: cur.toUpperCase() }).format(c / 100);

/** null when there is no e-Transfer email set (the page then says to call or write instead). */
export function eTransferSteps(f: ETransferFacts): ETransferSteps | null {
  const email = (f.email ?? '').trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || f.amountCents <= 0) return null;
  const amount = money(f.amountCents, f.currency);
  const message = f.reference.trim().slice(0, 40);
  return { email, message, amount, steps: [
    `Open your bank's app and send an Interac e-Transfer of ${amount} to ${email}.`,
    `Put ${message} as the message, so we match it to you.`,
    'We confirm it as soon as it arrives and email you. Nothing else to do.'
  ] };
}
