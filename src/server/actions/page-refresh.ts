'use server';
import { aiAvailable, aiChat } from '@almash/kit/ai';
import { said } from '@/lib/db/repo';
import { asStaff, currentStaff } from '@/server/staff';
import { aiSpend } from '@/server/ai-spend';
import { env } from '@/lib/env';
import type { Result } from '@/features/forms/Form';
import { DRAFT_SCHEMA, draftFaults, draftPrompt, parseDraft, type RefreshOne } from '@/features/seo/refresh';

/** Ask the AI adapter for a draft of one page on the refresh list. It only ever saves a draft: a person reads it and approves it. */
export async function draftWithAi(fd: FormData): Promise<Result> {
  if (!(await currentStaff())) return { ok: false, message: 'Your session ended. Sign in again from the hub.' };
  if (!aiAvailable(env)) return { ok: false, message: 'No AI writer is set up on this server. Write the new text yourself below.' };
  try {
    const id = String(fd.get('id') ?? '').slice(0, 40);
    const { one } = await asStaff<{ one: RefreshOne | null }>('staff_read', 'page_refresh', { id });
    if (!one) return { ok: false, message: 'That page is not on the list any more.' };
    const r = await aiChat(env, { ...draftPrompt(one), format: DRAFT_SCHEMA, maxTokens: 6000, temperature: 0.3 }, { purpose: 'page_refresh', background: true, spend: aiSpend, timeoutMs: 90_000 });
    if (!r.ok) return { ok: false, message: `The AI writer did not answer (${r.message}). Try again later or write the text yourself.` };
    const d = parseDraft(r.content);
    if (!d) return { ok: false, message: 'The AI writer sent something that is not a page. Try again.' };
    const bad = draftFaults(one, d);
    if (bad.length) return { ok: false, message: `The draft was thrown away because of ${bad.join(' and ')}. Try again or write the text yourself.` };
    await asStaff('staff_do', 'page_refresh_do', { id, do: 'draft', by: 'ai', ...d });
    return { ok: true, message: 'Draft saved. Read it, correct it and approve it below. Nothing on the site has changed.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
