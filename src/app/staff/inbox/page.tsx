import { Inbox } from '@almash/kit/inbox/Inbox';
import '@almash/kit/inbox/inbox.css';
import Link from 'next/link';
import { requireStaff } from '@/server/staff';

// One inbox (0281, kit inbox): website chat, email, contact forms and missed calls, one conversation a person. Who waits comes first.
export default async function InboxPage() {
  const { role } = await requireStaff('/staff/inbox');
  return <><h1>Inbox</h1><Inbox subject="Your message to Ajar" />{role === 'admin' || role === 'support' ? <p style={{ marginTop: 16 }}><Link href="/staff/leads?view=aside">Was a customer set aside by mistake?</Link></p> : null}</>;
}
