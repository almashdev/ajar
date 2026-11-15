import Link from 'next/link';
import { api } from '@/lib/db/repo';
import { day } from '@/lib/format';
import { requireAccount } from '@/server/account';
import { requireStore, storeHost } from '@/server/store';
import { STATUS_WORDS } from '@/lib/format';

// A renter's rentals in this store.
export async function generateMetadata() { const s = await requireStore(); return { title: `My rentals | ${s.name}`, robots: { index: false, follow: false } }; }
export default async function StoreAccount() {
  const [s, a, host] = await Promise.all([requireStore(), requireAccount('/account'), storeHost()]);
  const rows = await api<Array<{ id: string; number: string; status: string; title: string; start_date: string; end_date: string }>>('store_my_rentals', { account_id: a.id, host });
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <h1>My rentals with {s.name}</h1>
      {rows.length ? <ul className="thread">{rows.map((r) => <li key={r.id}><Link href={`/account/requests/${r.id}`}>{r.title}</Link> <span className="small muted">{r.number} · {day(r.start_date)} to {day(r.end_date)} · {STATUS_WORDS[r.status] ?? r.status}</span></li>)}</ul>
        : <p className="muted">No rentals yet. <Link href="/">See the items</Link>.</p>}
    </div>
  );
}
