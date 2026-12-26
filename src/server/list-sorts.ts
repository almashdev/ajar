import 'server-only';
import { savedSorts, type ListSort, type SavedSorts } from '@almash/kit/list';
import { repo } from '@/lib/db/repo';

/** The sort this person chose for each list (migration 0206); none when the database does not answer: a list then opens in its own order. */
export const sortsOf = async (staffId: string): Promise<SavedSorts> =>
  savedSorts(await (await repo()).rpc<unknown>('list_sorts', { p_person: staffId }, { schema: 'app' }).catch(() => null));
export const saveSort = async (staffId: string, list: string, sort: ListSort): Promise<unknown> =>
  (await repo()).rpc('list_sort_save', { p_person: staffId, p_list: list, p_sort: sort }, { schema: 'app' });
