import type { Block } from '@almash/kit/native-app/view';
import { kindOf, PICKED } from '@/features/pick/words';

/** Above the item we picked for a renter (REQ-053), in the app. */
export function pickedNote(q: URLSearchParams): Block[] {
  const kind = kindOf(q.get('pick') ?? '');
  return kind ? [{ t: 'note', tone: 'ok', text: PICKED }, { t: 'button', label: 'Change what you picked', kind: 'quiet', to: `/pick?kind=${kind}` }] : [];
}
