import 'server-only';
import { cache } from 'react';
import { blogTick, aiAsk, syncSeedTexts, type BlogStore, type Post, type PostStatus } from '@almash/kit/blog';
import { aiAvailable } from '@almash/kit/ai';
import { api } from '@/lib/db/repo';
import { env } from '@/lib/env';
import { aiSpend } from '@/server/ai-spend';
import { NOTES } from '@/features/notes/config';
import { NOTE_SEEDS } from '@/features/notes/seeds';

// REQ-085: the quiet blog's reads and writes, through the gateway (migration 0101).
type Row = Record<string, unknown>;
const toPost = (r: Row): Post => ({
  slug: String(r.slug), title: String(r.title), description: String(r.description), bodyMd: String(r.body_md), topicId: String(r.topic_id), personaId: String(r.persona_id),
  tags: (r.tags as string[]) ?? [], status: r.status as PostStatus, links: (r.links as string[]) ?? [], publishedAt: r.published_at ? new Date(r.published_at as string).toISOString() : null,
  updatedAt: new Date(r.updated_at as string).toISOString(), source: r.source as Post['source']
});

export const notesStore: BlogStore = {
  async list(o) { return (await api<Row[]>('note_list')).map(toPost).filter((p) => !o?.status || p.status === o.status); },
  async get(slug) { const r = await api<Row | null>('note_get', { slug }); return r ? toPost(r) : null; },
  async save(p) {
    await api('note_save', { slug: p.slug, title: p.title, description: p.description, body_md: p.bodyMd, topic_id: p.topicId, persona_id: p.personaId, tags: [...p.tags], status: p.status,
      links: [...p.links], published_at: p.publishedAt, source: p.source });
  }
};

export const publishedNotes = cache(() => notesStore.list({ status: 'published' }).catch(() => [] as Post[]));
export const publishedNote = cache(async (slug: string) => { const p = /^[a-z0-9][a-z0-9-]{1,119}$/.test(slug) ? await notesStore.get(slug).catch(() => null) : null; return p?.status === 'published' ? p : null; });

let running = false, failed: string | null = null;
const rest = new Map<string, number>(); // a subject that could not be written rests a day
/** The notes job: new seed posts at once, then one model-written post when the cadence allows. The model is slow, so the write runs in the
 *  background and never overlaps itself; the tick returns after the seeds. */
export async function runNotes(): Promise<{ seeded: number; writing: boolean }> {
  const seeded = await syncSeedTexts(notesStore, NOTE_SEEDS);
  if (failed) { const e = failed; failed = null; throw new Error(`the note was not written: ${e}`); }
  if (!aiAvailable(env) || running) return { seeded, writing: running };
  running = true;
  const topics = NOTES.topics.filter((t) => (rest.get(t.id) ?? 0) < Date.now() - 86_400_000);
  void blogTick({ cfg: { ...NOTES, topics }, store: notesStore, seeds: {}, ask: aiAsk(env, { spend: aiSpend }) }).then((r) => {
    const w = r.write;
    if (w.done === 'failed') { rest.set(w.topicId, Date.now()); failed = w.message ?? w.problems[0] ?? 'the text did not pass'; } else if (w.done === 'error') failed = w.message;
  }, (e: unknown) => { failed = e instanceof Error ? e.message : 'not reached'; }).finally(() => { running = false; });
  return { seeded, writing: true };
}
