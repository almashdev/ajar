import { browseWords } from '@almash/kit/chat';
import type { FeedAsk } from '../feed/types.ts';

// What the live chat asks the marketplace for (REQ-136). A town named in the message is the place, not a word to look for.
const plain = (s: string): string => ` ${s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f'\u2019.]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()} `;
/** Null when the message asks for no items. `towns` in the order a shared name is decided. */
export function chatAsk(text: string, towns: ReadonlyArray<{ id: string; name: string }>): Pick<FeedAsk, 'q' | 'place'> | null {
  const words = browseWords(text);
  if (!words) return null;
  const t = plain(text);
  let place: { id: string; name: string } | undefined;
  for (const x of towns) { const w = plain(x.name); if (w.length > 4 && w.length > plain(place?.name ?? '').length && t.includes(w)) place = x; }
  const town = new Set(plain(place?.name ?? '').trim().split(' '));
  const q = words.filter((w) => !town.has(plain(w).trim()) && !town.has(`${plain(w).trim()}s`)).join(' ');
  return { ...(q ? { q } : {}), ...(place ? { place: place.id } : {}) };
}
