// Kit steps (reference platform release 50, 4510 to 4513): the shapes app.step_track and app.step_board answer, and the
// words every portal shares (whose turn it is, a stage's state, the call script filled in). Pure: unit tested.
export type Actor = 'owner' | 'sales' | 'ops' | 'admin';
export type StageState = 'done' | 'current' | 'todo' | 'not_needed';
export type Viewer = 'owner' | 'staff';
export interface Stage {
  code: string; label: string; state: StageState; actor: Actor; owner_action: string; staff_action: string; bring: string | null; where: string | null; expected: string;
  call_script: string; items: Array<{ label: string; done: boolean }>; href: string | null; blockers: string[]; override: { status: 'done' | 'not_needed'; note: string; at: string } | null;
}
export interface Track { flow: string; title: string; subject_id: string; name: string; owner_id: string; owner_name: string; stages: Stage[]; stage: string | null; actor: Actor | null;
  done: number; total: number; stall_days: number; since: string; days_in_stage: number; nudges?: number; last_nudge_at?: string | null }
export interface BoardRow { subject_id: string; owner_id: string; stage: string | null; actor: Actor | null; since: string; days_in_stage: number; stalled: boolean; nudges: number; last_nudge_at: string | null; done_at: string | null; next_action: string | null }
export interface Board { flow: string; title: string; stall_days: number; stages: Array<{ code: string; label: string; actor: Actor; expected: string; call_script: string }>; rows: BoardRow[] }

export const ACTOR_WORDS: Record<Actor, string> = { owner: 'the owner', sales: 'Sales', ops: 'Operations', admin: 'an Admin' };
export const STATE_WORDS: Record<StageState, string> = { done: 'Done', current: 'Now', todo: 'Later', not_needed: 'Not needed' };

/** Whose turn it is, in the viewer's words: "Your turn" for the owner when it is theirs. */
export function waitsOn(actor: Actor | null, viewer: Viewer, brand: string): string {
  if (!actor) return 'Every step is done';
  if (viewer === 'owner') return actor === 'owner' ? 'Your turn' : `With ${brand}`;
  return actor === 'owner' ? 'Waiting on the owner' : `Waiting on ${ACTOR_WORDS[actor]}`;
}

/** The current stage's one action, in the viewer's words (the owner sees nothing to press on the team's turn). */
export function actionWords(s: Stage | undefined, viewer: Viewer): string | null {
  if (!s || s.state !== 'current') return null;
  if (viewer === 'owner') return s.owner_action;
  return s.actor === 'owner' ? `Help: ${s.staff_action}` : s.staff_action;
}

/** The call script with its {{placeholders}} filled; an unknown one stays as it was. */
export function fillScript(script: string, v: Record<string, string>): string {
  return script.replace(/\{\{(\w+)\}\}/g, (m, k: string) => v[k] ?? m);
}

/** "3 of 6 steps done" */
export const progressWords = (t: Pick<Track, 'done' | 'total'>) => `${t.done} of ${t.total} step${t.total === 1 ? '' : 's'} done`;
