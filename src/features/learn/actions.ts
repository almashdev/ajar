'use server';

import { redirect } from 'next/navigation';
import { learnError, parseAdminChange, parseQuiz } from '@almash/kit/learn';
import { requireAdmin, requireStaff } from '@/server/staff';
import { learn, LEARN } from './server';

// The academy's forms: a quiz attempt and a lesson read (any staff member, for themselves) and the setup edits (Admin).
// Every rule is the database's (app.learn_*); a refusal comes back to the same page in its own words.
const slugOf = (f: FormData) => { const v = f.get('slug'); return typeof v === 'string' && /^[a-z0-9][a-z0-9-]{1,60}$/.test(v) ? v : null; };
const withError = (to: string, e: string, hash = '') => `${to}?error=${encodeURIComponent(e)}${hash}`;

export async function learnQuiz(f: FormData) {
  const staff = await requireStaff(LEARN.academy);
  const slug = slugOf(f);
  const to = slug ? `${LEARN.academy}/${slug}` : LEARN.academy;
  const q = parseQuiz(f);
  if (!q) redirect(withError(to, 'Answer every question, then send your answers.', '#quiz'));
  let error: string | null = null;
  try { await learn.attempt(staff.id, q.slug, q.answers); } catch (e) { error = learnError(e); }
  redirect(error ? withError(to, error, '#quiz') : `${to}#quiz`);
}

export async function learnSeen(f: FormData) {
  const staff = await requireStaff(LEARN.academy);
  const slug = slugOf(f);
  const lesson = f.get('lesson');
  const to = slug ? `${LEARN.academy}/${slug}` : LEARN.academy;
  let error: string | null = null;
  try { if (typeof lesson === 'string') await learn.seen(staff.id, lesson); } catch (e) { error = learnError(e); }
  redirect(error ? withError(to, error) : to);
}

export async function learnSetup(f: FormData) {
  const staff = await requireAdmin(LEARN.setup);
  const change = parseAdminChange(f);
  if (!change) redirect(withError(LEARN.setup, 'That change was not understood.'));
  let error: string | null = null;
  try { await learn.save(staff.id, change); } catch (e) { error = learnError(e); }
  redirect(error ? withError(LEARN.setup, error) : `${LEARN.setup}?saved=1`);
}
