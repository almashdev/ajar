import 'server-only';
import { sharedRead } from '@almash/kit/src/db/repo.ts';
import { api } from '@/lib/db/repo';
import { NO_SHOPS, type ShopsRead } from '@/features/shops/match';

/** Every open rental shop, shared for a minute like the other public reads. A failed read never breaks a page. */
export const readShops = (): Promise<ShopsRead> => sharedRead<ShopsRead>('shops', () => api<ShopsRead>('shops')).catch(() => NO_SHOPS);
