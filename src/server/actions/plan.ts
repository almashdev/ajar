'use server';
import { startPurchase } from '@/server/actions/sponsored';
import type { Result } from '@/features/forms/Form';

// Lister plans (YP-23): start Plus or Pro (first month by card, then renewed from the card on file); use the plan's
// featured days on a listing. Cancelling is the same as for every monthly plan (cancelPlan).
export async function startListerPlan(fd: FormData): Promise<Result> { return startPurchase({ kind: 'lister_plan', package: String(fd.get('package') ?? '') }); }
export async function usePlanFeatured(fd: FormData): Promise<Result> {
  const r = await startPurchase({ kind: 'featured', pay: 'plan', listing_id: String(fd.get('listing_id') ?? ''), days: String(fd.get('days') ?? '7') });
  return r.ok ? { ok: true, message: 'Featured with your plan days.' } : r;
}
