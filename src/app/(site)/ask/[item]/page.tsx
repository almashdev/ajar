import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AuthShell, privateMeta } from '@/features/account/AuthShell';
import { Form } from '@/features/forms/Form';
import { api } from '@/lib/db/repo';
import { askItem } from '@/server/actions/sourcing';

// REQ-105: ask a rental business from Ajar's directory for an item. It has no price on Ajar yet, so this is a request,
// not a booking. The page promises an answer only from a business that joined, and a similar item only while the chase is on.
export const metadata = privateMeta('Ask for this item');
interface Item { id: string; title: string; business: string; place: string; place_id: string; category: string; joined: boolean; chase: boolean }
export default async function Ask({ params }: { params: Promise<{ item: string }> }) {
  const { item } = await params;
  if (!/^[0-9a-f-]{36}$/.test(item)) notFound();
  const [x] = await api<Item[]>('source_items', { item_id: item });
  if (!x) notFound();
  return (
    <AuthShell title={`Ask for ${x.title}`} lead={`${x.business}, ${x.place}. ${x.joined ? 'The business answers on Ajar.' : 'This business has not joined Ajar yet, so an answer is not certain. Our support team sees your request.'}${x.chase ? ' If nobody has answered within the hour, we ask about a similar item nearby and tell you.' : ''}`}>
      <Form action={askItem} submit="Send my request" testId="ask-form">
        <input type="hidden" name="item_id" value={x.id} />
        <label className="field"><span>First day</span><input type="date" name="start" required /></label>
        <label className="field"><span>Last day</span><input type="date" name="end" required /></label>
        <label className="field"><span>Message (optional)</span><textarea name="message" maxLength={2000} /><small>Phone numbers and emails are hidden.</small></label>
      </Form>
      <p className="small"><Link href={`/in/${x.place_id}`}>More rentals in {x.place}</Link></p>
    </AuthShell>
  );
}
