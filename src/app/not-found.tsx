import Link from 'next/link';
import { Closed } from '@/features/site/Closed';

export const metadata = { title: 'Page not found | Ajar', robots: { index: false, follow: true } };
export default function NotFound() {
  return <><header className="top"><div className="wrap"><Link className="brand" href="/" aria-label="Ajar home"><img src="/brand/ajar-mark.svg" alt="" width={34} height={34} /><img src="/brand/ajar-type.svg" alt="" width={52} height={26} className="brand-type" /></Link></div></header><main id="main"><Closed /></main></>;
}
