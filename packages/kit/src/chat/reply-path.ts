// Live chat: what happens when the assistant does not reply (from CarmaCars reply-path.ts). Words for the visitor's
// hand-over and a note for staff. Pure.
import type { AgentResult } from './agent.ts';

export const QUOTA_REASON = 'the assistant is off for today (daily AI allowance reached)';

export const failureNote = (msg: string) => `The assistant could not reply (${msg.replace(/\s+/g, ' ').slice(0, 200)}). Live chat shows "AI replies paused" until a reply works again. Please answer the visitor.`;
export const pausedNote = (reason: string) => `AI replies paused: ${reason}. Please answer the visitor.`;

/** The hand-over for a result without a reply: the reason staff see, whether it is the day's allowance, and a note when it failed. */
export function handoffFor(r: Pick<AgentResult, 'ok' | 'error' | 'handoff'>): { reason: string; quota: boolean; note: string | null } {
  if (r.error?.startsWith('quota')) return { reason: QUOTA_REASON, quota: true, note: pausedNote('today\'s AI allowance for live chat is used') };
  if (!r.ok) return { reason: r.handoff?.reason ?? 'the assistant is not available', quota: false, note: failureNote(r.error ?? 'no answer from the model') };
  return { reason: r.handoff?.reason ?? 'the assistant handed over', quota: false, note: null };
}
