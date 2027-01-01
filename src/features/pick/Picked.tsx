import Link from 'next/link';
import type { SP } from '@/features/feed/query';
import { kindOf, PICK, PICKED, readPick } from './words';

/** Above the item we picked for a renter (REQ-053). Nothing on any other visit. */
export function Picked({ sp }: { sp: SP }) {
  const kind = kindOf(sp.pick), a = readPick(sp);
  return kind ? <p className="note" role="status" data-testid="picked">{PICKED} <Link href={`${PICK}?kind=${kind}${a.start ? `&from=${a.start}&to=${a.end}` : ''}`}>Change what you picked</Link></p> : null;
}
