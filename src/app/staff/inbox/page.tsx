import { Inbox } from '@almash/kit/inbox/Inbox';
import '@almash/kit/inbox/inbox.css';
import { requireStaff } from '@/server/staff';

// One inbox (0273, kit inbox): website chat, email, contact forms and missed calls, one conversation a person. Who waits comes first.
export default async function InboxPage() {
  await requireStaff('/staff/inbox');
  return <><h1>Inbox</h1><Inbox subject="Your message to Ajar" /></>;
}
