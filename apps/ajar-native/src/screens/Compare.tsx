import { useEffect, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import { ViewScreen } from '../ViewScreen';
import { compareList, split } from '../path';
import { Screen, Skeleton } from '../ui';

// The website keeps the compare list in the browser; the app keeps it on the phone and asks the server for the table.
const KEY = 'ajar.compare';
export function Compare({ path }: { path: string }) {
  const [ids, setIds] = useState<string | null>(null);
  useEffect(() => {
    (async () => {
      const q = split(path).query;
      const shared = new URLSearchParams(q).get('ids');
      const list = shared ? shared.split(',') : compareList(((await SecureStore.getItemAsync(KEY)) ?? '').split(','), q);
      if (!shared) await SecureStore.setItemAsync(KEY, list.join(','));
      setIds(list.join(','));
    })();
  }, [path]);
  if (ids === null) return <Screen><Skeleton lines={4} /></Screen>;
  return <ViewScreen key={ids} path={`/compare?ids=${encodeURIComponent(ids)}`} />;
}
