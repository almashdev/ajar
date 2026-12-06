import { ChatInbox } from '@almash/kit/src/chat/Inbox.tsx';
import { requireStaff } from '@/server/staff';

export const metadata = { title: 'Live chat', robots: { index: false, follow: false } };

// Live chat (0094): visitors waiting for a person come first. Staff reply, take, hand back, add a staff-only note and close.
export default async function Chat() {
  await requireStaff('/staff/chat');
  return (
    <>
      <h1>Live chat</h1>
      <p className="muted">Visitors from ajar.rent. The assistant answers first and hands over when a person is needed.</p>
      <ChatInbox endpoint="/api/staff/chat" />
    </>
  );
}
