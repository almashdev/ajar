import Link from 'next/link';
import { plainWords } from '@/features/staff/words';
import { asStaff } from '@/server/staff';
import { Table } from '@/features/staff/ui';
import { plural, when } from '@/lib/format';

interface M { id: string; number: string; status: string; listing: string; last_from: string; last_body: string; at: string; messages: number; needs_reply: boolean }
// Every rent request conversation, newest message first. "Needs a reply" means the renter or the lister wrote last on an open request.
export default async function Inbox() {
  const rows = await asStaff<M[]>('staff_read', 'inbox');
  return (
    <>
      <h1>Messages</h1>
      <p className="muted">Conversations between renters and listers on a rent request, newest first. Open one to read it all, call or email the person, and write a note.</p>
      <Table head={['Latest', 'Request', 'Item', 'Last message', '']} empty="No messages yet." label="Messages"
        rows={rows.map((m) => [when(m.at), <Link key="r" href={`/staff/requests/${m.id}`}>{m.number}</Link>, m.listing,
          <span key="b"><span className="small muted">{plainWords(m.last_from)}:</span> {m.last_body}<br /><span className="small muted">{plural(m.messages, 'message')}</span></span>,
          m.needs_reply ? <span key="n" className="badge warn">Needs a reply</span> : <span key="n" className="small muted">Answered</span>])} />
    </>
  );
}
