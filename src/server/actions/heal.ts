'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { door, said } from '@/lib/db/repo';
import { requireAdmin } from '@/server/staff';

// Admin > Self-healing and the Admin's email rules (0088, kit heal and admin-email-quiet), through the door: it checks the
// Admin, passes the staff id and audits each change. A refusal comes back to the page in its own words.
const back = (ok: boolean, m: string): never => redirect(`/admin/self-healing?ok=${ok ? 1 : 0}&m=${encodeURIComponent(m)}`);
async function run(name: 'heal_resolve' | 'heal_save_fix' | 'heal_playbook_toggle', p: Record<string, unknown>, done: string): Promise<void> {
  const me = await requireAdmin('/admin/self-healing');
  let error: string | null = null;
  try { await door(me.id, 'admin_do', name, p); } catch (e) { error = said(e); }
  back(error === null, error ?? done);
}
export async function healResolve(f: FormData): Promise<void> { await run('heal_resolve', { incident: String(f.get('incident') ?? ''), note: String(f.get('note') ?? '') }, 'Resolved.'); }
export async function healSaveFix(f: FormData): Promise<void> { await run('heal_save_fix', { incident: String(f.get('incident') ?? ''), action: String(f.get('action') ?? '') }, 'Saved to the fix library and resolved.'); }
export async function healToggle(f: FormData): Promise<void> { await run('heal_playbook_toggle', { id: String(f.get('id') ?? ''), enabled: f.get('enabled') === 'true' }, f.get('enabled') === 'true' ? 'Switched on.' : 'Switched off.'); }
export async function emailRuleSet(f: FormData): Promise<void> {
  const me = await requireAdmin('/admin/settings');
  await door(me.id, 'admin_do', 'email_rule_set', { template: String(f.get('template') ?? ''), mode: String(f.get('mode') ?? '') || null });
  revalidatePath('/admin/settings');
}
