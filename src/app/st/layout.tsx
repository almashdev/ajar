import { currentStore } from '@/server/store';
import { currentAccount } from '@/server/account';
import { StoreChrome } from '@/features/store/Chrome';

// The pages of a white-label store (served from /st by the proxy for a store host).
export const dynamic = 'force-dynamic';
export default async function StoreLayout({ children }: { children: React.ReactNode }) {
  const [store, account] = await Promise.all([currentStore(), currentAccount().catch(() => null)]);
  return <StoreChrome store={store} account={account}>{children}</StoreChrome>;
}
