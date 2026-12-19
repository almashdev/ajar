import '@almash/kit/reply-watch/reply-watch.css';
import { ReplyChannelsTable, type ReplyChannelRow } from '@almash/kit/reply-watch';
import { asStaff, requireAdmin } from '@/server/staff';

// Admin > Reply channels (REQ-108, kit 0.37.0): each channel, when its last message came in and was answered, who answered this
// week, and how many waited past the window. A message with no reply in 10 minutes also opens a To do (job reply-watch).
export const metadata = { title: 'Reply channels', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';
export default async function ReplyChannelsPage() {
  await requireAdmin('/admin/reply-channels');
  const rows = await asStaff<ReplyChannelRow[]>('admin_read', 'reply_channels');
  return (<>
    <h1>Reply channels</h1>
    <p className="muted">Every message gets a reply within its window. A late one opens a To do.</p>
    <ReplyChannelsTable rows={rows} />
  </>);
}
