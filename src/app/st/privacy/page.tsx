import { requireStore } from '@/server/store';

// A store's privacy notice.
export async function generateMetadata() { const s = await requireStore(); return { title: `Privacy | ${s.name}`, description: `What ${s.name} keeps about you when you rent, why, who sees it and your choices about your account and messages.`.slice(0, 160), alternates: { canonical: `${s.origin}/privacy` } }; }
export default async function StorePrivacy() {
  const s = await requireStore();
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <h1>Privacy</h1>
      <p>When you rent from {s.name}, your name, email, mobile number, rental requests, messages and signed rental terms are kept so your rental can happen and so there is a record of it.</p>
      <h2>Who sees it</h2><p>{s.name} sees your first name, your messages and, for a booked rental, what it needs to hand over the item. Your card details go straight to the payment processor and are never stored here. The booking system that runs this store keeps the records securely and uses them only to provide the service, to prevent fraud and to meet the law.</p>
      <h2>Emails and texts</h2><p>You get emails about your account and rentals. Urgent changes to a rental can also come by text. No marketing is sent without your consent.</p>
      <h2>Your choices</h2><p>You can see and change your details from your rental pages, ask for a copy of your data, or ask for your account to be deleted. Some records are kept as the law requires.</p>
    </div>
  );
}
