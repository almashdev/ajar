import 'server-only';
import type { InboxDeps } from '@almash/kit/inbox';
import { Refusal } from '@/lib/db/repo';
import { staffDb } from '@/server/chat';
import { investorDeps } from '@/server/investor';
import { asStaff, type Staff } from '@/server/staff';

/** What the inbox needs (0287, kit inbox), for the website's page and the app's. The database decides what this person sees and may do. */
export const inboxDeps = (st: Staff): InboxDeps => ({
  by: st.id, chat: staffDb, refusal: (e) => (e instanceof Refusal ? e.message : null),
  read: (p) => asStaff('staff_read', 'inbox', p), act: (p) => asStaff('staff_do', 'inbox_do', p),
  email: { brand: investorDeps().brand, from: st.name, send: (p) => asStaff('staff_do', 'lead_email', p) }
});
