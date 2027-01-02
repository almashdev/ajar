import Link from 'next/link';
import { redirect } from 'next/navigation';
import { KindTiles } from '@almash/kit/by-category/KindTiles';
import '@almash/kit/by-category/by-category.css';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { NearPicker } from '@/features/feed/NearPicker';
import { one, type SP } from '@/features/feed/query';
import { PickForm } from '@/features/pick/PickForm';
import { NONE, PICK, PICK_H1, PICK_LEAD, readPick } from '@/features/pick/words';
import { comingWeekend } from '@/features/shops/match';
import { Crumbs, JsonLd } from '@/features/site/parts';
import { CategoryBar } from '@/features/site/CategoryBar';
import { todayIso, torontoTime } from '@/lib/dates';
import { SITE } from '@/lib/site-seo';
import { whereNow } from '@/server/feed';
import { kindTiles, pickFor, pickKinds } from '@/server/pick';
import { readShops } from '@/server/shops';
import { boot } from '@/server/site';

// Rent by kind (REQ-053, platform REQ-148): the kind, the days, then the page of the item we picked, with its price and the days
// already in the request.
type P = { searchParams: Promise<SP> };
export async function generateMetadata({ searchParams }: P) {
  return pageMeta(SITE, { title: 'Pick a kind, we pick the item', path: PICK, noindex: Object.keys(await searchParams).length > 0,
    description: 'Need a drill, a party tent, a speaker or a bike? Say the kind and the days. We pick the lowest price a day near you, and you see it before you send anything.' });
}
export default async function PickPage({ searchParams }: P) {
  const sp = await searchParams, [b, sr] = await Promise.all([boot(), readShops()]), here = await whereNow(sr, b), a = readPick(sp), kind = (await pickKinds(here)).find((k) => k.code === a.kind);
  let note = '';
  if (kind && a.start) {
    const to = await pickFor(here, a).catch(() => undefined);
    if (to) redirect(to);
    note = to === null ? NONE : 'That did not work. Try again in a moment.';
  }
  const back = { ...a, ...(a.start ? {} : readPick({ start: one(sp.from), end: one(sp.to) })) }, days = back.start ? [back.start, back.end] as const : comingWeekend(todayIso(), torontoTime());
  return (
    <div className="wrap">
      <JsonLd trail={[['Home', '/'], ['Pick a kind']]} path={PICK} />
      <Crumbs trail={kind ? [['Home', '/'], ['Pick a kind', PICK], [kind.label]] : [['Home', '/'], ['Pick a kind']]} /><CategoryBar />
      <h1>{kind ? kind.label : PICK_H1}</h1>
      <p className="muted">{PICK_LEAD}</p>
      <div className="feed-bar"><NearPicker name={here.name} me={here.me} back={kind ? `${PICK}?kind=${kind.code}` : PICK} /></div>
      {note ? <p className="note" role="alert" data-testid="none">{note} <Link href="/rent">See everything</Link></p> : null}
      {kind ? <><PickForm kind={kind.code} start={days[0]} end={days[1]} min={todayIso()} /><p><Link href={PICK}>Pick another kind</Link></p></> : <KindTiles kinds={await kindTiles(here)} title="What do you need?" />}
    </div>
  );
}
