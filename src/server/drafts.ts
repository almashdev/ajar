import 'server-only';
import { titleFromFile } from '@/lib/csv';
import { api, Refusal } from '@/lib/db/repo';
import { withinLimit } from '@/server/account';

/** One draft for one photo of a set, titled from the file's name. The photo is added to it next (api/upload, kind=draft). */
export async function draftFromPhoto(account: string, name: string): Promise<{ id: string; title: string }> {
  if (!(await withinLimit('listing-photo-set', 200, '1 hour', account))) throw new Refusal('That is a lot of items. Wait a while.', 'P0001');
  const r = await api<{ rows: Array<{ ok: boolean; id?: string; title: string; error?: string }> }>('listings_import', { account_id: account, rows: [{ title: titleFromFile(name.slice(0, 200)) || 'New item' }] });
  const x = r.rows[0]!;
  if (!x.ok || !x.id) throw new Refusal(x.error ?? 'Not added.', 'P0001');
  return { id: x.id, title: x.title };
}
