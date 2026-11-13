// The minute tick: ONE endpoint, called every minute by the host's scheduler (Vercel cron, GitHub Actions, a systemd
// timer), which runs the jobs that are due. Jobs are listed once with their cadence; this decides which are due for a
// given minute without any state, so a missed minute is caught at the next and two instances never need a lock for it.
export interface Job { name: string; every?: number; dailyAt?: string; weekdays?: number[]; run: (now: Date) => Promise<unknown> }

const minutes = (t: number, offset: number) => Math.floor(t / 60_000) + offset;
export function due(job: Pick<Job, 'every' | 'dailyAt' | 'weekdays'>, now: number, offsetMinutes = 0): boolean {
  const local = new Date(now + offsetMinutes * 60_000);
  if (job.weekdays && !job.weekdays.includes(local.getUTCDay())) return false;
  if (job.dailyAt) { const [h, m] = job.dailyAt.split(':').map(Number); return local.getUTCHours() === h && local.getUTCMinutes() === (m ?? 0); }
  const n = job.every ?? 1;
  return minutes(now, 0) % n === 0;
}
export interface TickResult { name: string; ok: boolean; error?: string; ms: number }
/** Runs the due jobs one after another; one failing never stops the next. Errors are named, not detailed (no secrets in logs). */
export async function tick(jobs: readonly Job[], now = new Date(), offsetMinutes = 0): Promise<TickResult[]> {
  const out: TickResult[] = [];
  for (const j of jobs.filter((x) => due(x, now.getTime(), offsetMinutes))) {
    const t0 = Date.now();
    try { await j.run(now); out.push({ name: j.name, ok: true, ms: Date.now() - t0 }); }
    catch (e) { out.push({ name: j.name, ok: false, error: e instanceof Error ? e.name : 'error', ms: Date.now() - t0 }); }
  }
  return out;
}
