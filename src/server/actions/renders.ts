'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { repo } from '@/lib/db/repo';
import { requireStaff } from '@/server/staff';
import { renderProviders } from '@/integrations/renders';

// Listing photo renders (0084, kit photos): the staff page's report and its two actions, Admin and Trust and Safety only.
async function allowed() {
  const s = await requireStaff('/staff/listings/renders');
  if (s.role !== 'admin' && s.role !== 'trust_safety') redirect('/staff');
  return s;
}
export interface RenderReport { enabled: boolean; counts: Record<string, number>; flagged: Array<{ id: string; source: string; source_id: string; reason: string | null; tries: number; updated_at: string }> }
export async function renderReport(): Promise<RenderReport> {
  await allowed();
  const r = await (await repo()).rpc<Omit<RenderReport, 'enabled'>>('photo_render_report', {});
  return { enabled: renderProviders().length > 0, counts: r?.counts ?? {}, flagged: r?.flagged ?? [] };
}
export async function photoRenderSet(f: FormData): Promise<void> {
  await allowed();
  const id = String(f.get('id') ?? ''), action = String(f.get('action') ?? '');
  if (!/^[0-9a-f-]{36}$/.test(id) || !['again', 'off'].includes(action)) return;
  await (await repo()).rpc('photo_render_set', { p_id: id, p_action: action });
  revalidatePath('/staff/listings/renders');
}
