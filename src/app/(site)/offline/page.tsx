import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';

// Shown by the service worker when a page is opened with no network (row 121).
export const metadata = privateMeta('Offline');
export default function Offline() {
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <h1>You are offline</h1>
      <p>Ajar needs a connection to show listings, prices and your rentals. Check your Wi-Fi or data, then try again.</p>
      <p><Link className="btn btn--primary amber" href="/">Try again</Link></p>
    </div>
  );
}
