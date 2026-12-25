import { pickRelease } from '@almash/kit/whatsnew';
import { WhatsNew as Popup } from '@almash/kit/whatsnew/widget';
import '@almash/kit/whatsnew/whatsnew.css';
import { asStaff, currentStaff } from '@/server/staff';
import { markReleaseSeen, markReleasesSeen } from './actions';
import { notesFor } from './notes';

// The "What's new" link in the staff menu bar; the pop-up opens by itself until this person has read the notes to the end.
export async function WhatsNew() {
  const [me, r] = await Promise.all([currentStaff(), asStaff<{ seen: string[] }>('staff_read', 'release_seen').catch(() => null)]);
  const pick = me && r ? pickRelease(notesFor(me.role), r.seen) : null;
  if (!pick) return null;
  return <Popup {...pick.latest} autoOpen={pick.autoOpen} onSeen={markReleaseSeen} onSeenAll={markReleasesSeen} className="btn ghost sm" />;
}
