import { requireStore } from '@/server/store';

// A store's rental terms: the owner rents out their own items; the booking system takes the payment for them.
export async function generateMetadata() { const s = await requireStore(); return { title: `Rental terms | ${s.name}`, description: `How renting from ${s.name} works: booking, payment, the deposit hold, cancellations and looking after the item.`.slice(0, 160), alternates: { canonical: `${s.origin}/terms` } }; }
export default async function StoreTerms() {
  const s = await requireStore();
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <h1>Rental terms</h1>
      <p>{s.name} rents out its own items. When you book, your rental is with {s.name}.</p>
      <h2>Booking and paying</h2><p>Send a rent request for your days. When it is accepted you read and sign the rental terms for that rental and pay by card on one page. The price shows the rental, a service fee and any tax before you pay. Card details go straight to the payment processor and are never stored on this site.</p>
      <h2>Deposit hold</h2><p>Some items carry a refundable deposit hold, placed on your card the morning of pickup. It is a hold, not a charge, and it is released after the return unless a claim for damage, a late return or a loss is approved after both sides are heard.</p>
      <h2>Cancelling</h2><p>The rental terms you sign show when you get all or part of your payment back. If {s.name} cancels, you get everything back.</p>
      <h2>Looking after the item</h2><p>Use it with care for its normal purpose, return it on time, clean and complete, and say at once if anything goes wrong. You are responsible for loss and for damage beyond normal wear while you have it.</p>
      <h2>Messages and privacy</h2><p>Messages about your rental stay on your rental page. See the <a href="/privacy">privacy notice</a>.</p>
    </div>
  );
}
