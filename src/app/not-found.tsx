import Link from 'next/link';
import { storeHost } from '@/server/store';
import { Closed } from '@/features/site/Closed';

export const metadata = { title: 'Page not found | Ajar', robots: { index: false, follow: true } };
// the page of a store carries this file's result in its data: nothing of Ajar may be in it
export default async function NotFound() {
  if (await storeHost()) return <main id="main" className="wrap page"><h1>Page not found</h1><p><Link href="/">Back to the store</Link></p></main>;
  return <><header className="top"><div className="wrap"><Link className="brand" href="/" aria-label="Ajar home"><img src="/brand/ajar-mark.svg" alt="" width={34} height={34} /><img src="/brand/ajar-type.svg" alt="" width={52} height={26} className="brand-type" /></Link></div></header><main id="main"><Closed /></main></>;
}
