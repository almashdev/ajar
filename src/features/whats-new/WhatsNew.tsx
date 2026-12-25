import { pickRelease } from '@almash/kit/whatsnew';
import { WhatsNew as Popup } from '@almash/kit/whatsnew/widget';
import '@almash/kit/whatsnew/whatsnew.css';
import { asStaff } from '@/server/staff';
import { markReleaseSeen, markReleasesSeen } from './actions';
import { STAFF_NOTES } from './notes';

// The "What's new" link in the staff menu bar; the pop-up opens by itself until this person has read the notes to the end.
export async function WhatsNew() {
  const r = await asStaff<{ seen: string[] }>('staff_read', 'release_seen').catch(() => null);
  const pick = r ? pickRelease(STAFF_NOTES, r.seen) : null;
  if (!pick) return null;
  return <Popup {...pick.latest} autoOpen={pick.autoOpen} onSeen={markReleaseSeen} onSeenAll={markReleasesSeen} className="btn ghost sm" />;
}
