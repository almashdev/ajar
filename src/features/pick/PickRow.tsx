import Link from 'next/link';
import { kindLine } from '@almash/kit/by-category';
import type { Where } from '@/features/feed/near';
import { pickKinds } from '@/server/pick';
import { PICK } from './words';

/** One line on the home page: the kinds we pick the item for, with what each starts from near the visitor. */
export async function PickRow({ here }: { here: Where }) {
  const open = (await pickKinds(here)).filter((k) => k.open).slice(0, 10);
  return open.length ? <ul className="feed-pills" aria-label="Pick a kind, we pick the item" data-testid="pick-row"><li><Link href={PICK}>We pick for you</Link></li>{open.map((k) => <li key={k.code}><Link href={k.href} rel="nofollow" prefetch={false}>{k.label} <small>{kindLine(k)}</small></Link></li>)}</ul> : null;
}
