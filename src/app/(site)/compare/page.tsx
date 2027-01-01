import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { api, said } from '@/lib/db/repo';
import { CONDITIONS, money, perDay, plural, dayWord } from '@/lib/format';
import { media, type Card } from '@/server/site';
import { Crumbs, JsonLd, Notice } from '@/features/site/parts';
import { CompareOpen, CompareRemove } from '@/features/market/Compare';

// Compare up to four listings side by side (YP-27): price, deposit, the category details and the rating. The list
// lives in the address, so it can be shared; it is never indexed.
export const generateMetadata = () => pageMeta(SITE, { title: 'Compare rentals side by side', description: 'Compare up to four rentals on Ajar side by side: price per day and week, deposit hold, condition, details and reviews.', path: '/compare', noindex: true });
interface Row extends Card { deposit_cents: number; min_days: number; units: number; instant_book: boolean; price_hour_cents: number | null; rating: { count: number; average: number | null }; attributes: Record<string, string> }
type SP = { searchParams: Promise<{ ids?: string }> };
export default async function Compare({ searchParams }: SP) {
  const ids = ((await searchParams).ids ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean).slice(0, 10);
  let rows: Row[] = []; let err: string | null = null;
  if (ids.length) { try { rows = await api<Row[]>('compare', { slugs: ids }); } catch (e) { err = said(e); } }
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r.attributes)))];
  const yes = (v: string | undefined) => (v === 'yes' ? 'Yes' : v === 'no' ? 'No' : v ?? '');
  const line = (label: string, f: (r: Row) => React.ReactNode) => <tr key={label}><th scope="row">{label}</th>{rows.map((r) => <td key={r.id}>{f(r)}</td>)}</tr>;
  const all = (c: string) => rows.every((r) => r.category_id === c);
  const trail = [['Home', '/'], ['Browse rentals', '/rent'], ['Compare']] as const;
  return (
    <div className="wrap">
      <JsonLd trail={trail} path="/compare" />
      <Crumbs trail={trail} />
      <h1>Compare rentals</h1>
      {err ? <Notice kind="bad">{err}</Notice> : null}
      {rows.length ? (
        <div className="scroll" tabIndex={0} role="region" aria-label="Listings side by side"><table className="tbl compare" data-testid="compare-table">
          <thead><tr><th scope="col"><span className="visually-hidden">Detail</span></th>{rows.map((r) => <th key={r.id} scope="col">
            {r.photo ? <img src={media(r.photo.key)} alt={r.photo.alt || r.title} width={160} height={120} loading="lazy" style={{ objectFit: 'cover', display: 'block' }} /> : null}
            <Link href={`/listing/${r.slug}`}>{r.title}</Link><br /><CompareRemove slug={r.slug} rest={rows.filter((x) => x.slug !== r.slug).map((x) => x.slug)} /></th>)}</tr></thead>
          <tbody>
            {line(all('stays') ? 'Per night' : 'Per day', (r) => (r.category_id === 'stays' && !all('stays') ? perDay(r.price_day_cents, r.category_id) : money(r.price_day_cents)))}
            {line('Per week', (r) => (r.price_week_cents ? money(r.price_week_cents) : 'None'))}
            {line('Per hour', (r) => (r.price_hour_cents ? money(r.price_hour_cents) : 'None'))}
            {line('Deposit hold', (r) => (r.deposit_cents ? money(r.deposit_cents) : 'None'))}
            {line('Shortest rental', (r) => plural(r.min_days, dayWord(r.category_id)))}
            {line('Condition', (r) => CONDITIONS[r.condition] ?? '')}
            {line('Pickup area', (r) => r.place)}
            {line('Instant book', (r) => (r.instant_book ? 'Yes' : 'No'))}
            {line('Reviews', (r) => (r.rating.count ? `${Number(r.rating.average).toFixed(1)} of 5 (${r.rating.count})` : 'None yet'))}
            {keys.map((k) => line(k, (r) => yes(r.attributes[k])))}
          </tbody></table></div>
      ) : <><p>Press Compare on up to four listings, then open this page to see them side by side.</p><CompareOpen /><p><Link href="/rent">Browse rentals</Link></p></>}
    </div>
  );
}
