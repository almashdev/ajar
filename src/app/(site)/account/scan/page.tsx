import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { requireAccount } from '@/server/account';
import { Notice } from '@/features/site/parts';
import { Scan } from '@/features/handover/Scan';

// Scan an item label at the pickup or the return (YP-21).
export const metadata = privateMeta('Scan a label');
export default async function ScanPage({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const [, sp] = await Promise.all([requireAccount('/account/scan'), searchParams]);
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <p><Link href="/account">Back to my account</Link></p>
      <h1>Scan a label</h1>
      <p>Point the camera at the code on the item. It opens the pickup or return check for that item&rsquo;s rental.</p>
      {sp.e ? <Notice kind="bad">{sp.e.slice(0, 200)}</Notice> : null}
      <Scan />
    </div>
  );
}
