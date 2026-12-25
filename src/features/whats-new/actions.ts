'use server';
import { asStaff } from '@/server/staff';
import { STAFF_NOTES } from './notes';

// The pop-up marks the notes as read when the person dismisses it. The database checks each name; a refusal changes nothing.
export async function markReleaseSeen(release: string): Promise<void> {
  await asStaff('staff_do', 'release_seen_mark', { release }).catch(() => undefined);
}
/** Every note of one pop-up in one call: a second call would be lost when the person opens another page at once. */
export async function markReleasesSeen(releases: string[]): Promise<void> {
  for (const n of STAFF_NOTES) if (releases.includes(n.release)) await asStaff('staff_do', 'release_seen_mark', { release: n.release }).catch(() => undefined);
}
