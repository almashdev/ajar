import 'server-only';
import { cache } from 'react';
import { api } from '@/lib/db/repo';
import { settle } from '@/lib/settle';
import { mergeChecks, type DataCheck } from '@/features/account/now';

// Read once a request, used by the account frame (the one line, the menu's count) and the account home (the full list).
export const accountChecks = cache(async (id: string): Promise<DataCheck[]> => mergeChecks((await settle(api<{ checks: DataCheck[] }>('data_checks', { account_id: id }), { checks: [] }, 'data checks')).checks));
export const unreadUpdates = cache(async (id: string): Promise<number> => (await settle(api<{ unread: number }>('updates', { account_id: id, limit: 1 }), { unread: 0 }, 'updates count')).unread);
