// Self-healing (kit 0.2.0; reference platform release 50, 4800). The database engine is sql/self-heal.sql.tmpl; this is
// the minute tick's side: report each job's result, run again the jobs a fix asked for, then run the engine.
import { tick, type Job, type TickResult } from '../platform/tick.ts';

/** The two database calls the tick makes, through the business's own door. */
export interface HealDb {
  /** app.heal_tick_report(p jsonb): stores the results, answers the job names to run again now. */
  report(results: TickResult[]): Promise<string[]>;
  /** app.job_heal(): opens incidents, runs fixes, checks them, escalates. */
  heal(): Promise<unknown>;
}

/** The minute tick with self-healing: the due jobs, the jobs a fix asked to run again (once each), then the engine.
 *  A failing report or engine never stops the tick: its failure is returned as the `heal` result. */
export async function tickWithHeal(jobs: readonly Job[], db: HealDb, now = new Date(), offsetMinutes = 0): Promise<TickResult[]> {
  const out = await tick(jobs, now, offsetMinutes);
  const t0 = Date.now();
  try {
    const again = await db.report(out);
    for (const j of jobs.filter((x) => again.includes(x.name))) {
      const t1 = Date.now();
      try { await j.run(now); out.push({ name: j.name, ok: true, ms: Date.now() - t1 }); }
      catch (e) { out.push({ name: j.name, ok: false, error: e instanceof Error ? e.name : 'error', ms: Date.now() - t1 }); }
    }
    if (again.length) await db.report(out.filter((r) => again.includes(r.name)));
    await db.heal();
    out.push({ name: 'heal', ok: true, ms: Date.now() - t0 });
  } catch (e) {
    out.push({ name: 'heal', ok: false, error: e instanceof Error ? e.name : 'error', ms: Date.now() - t0 });
  }
  return out;
}

export interface HealIncident {
  id: string; number: number; source: string; key: string; title: string; detail: string | null; state: string | null; path: string | null;
  status: 'open' | 'healing' | 'healed' | 'escalated'; money: boolean; first_seen: string; last_seen: string; seen_count: number; attempts: number;
  healed_at: string | null; healed_by: string | null; escalated_at: string | null; escalation_reason: string | null; resolution_note: string | null;
  tried: Array<{ at: string; action: string; playbook: string | null; result: string; verified: boolean | null }>;
}
export interface HealPlaybook {
  id: string; key: string; title: string; source: string; action: string; action_label: string; action_kind: 'db' | 'server'; enabled: boolean;
  successes: number; failures: number; consecutive_failures: number; last_run_at: string | null; disabled_reason: string | null; builtin: boolean; learned_from: string | null;
}
export interface HealStatus {
  enabled: boolean;
  counts: { open: number; escalated: number; healed_7d: number; healed_by_playbook_7d: number; attempts_7d: number };
  incidents: HealIncident[]; playbooks: HealPlaybook[];
  actions: Array<{ key: string; label: string; kind: 'db' | 'server'; description: string }>;
  server: { reported_at: string | null; web_tag: string | null; previous_tag: string | null; deployed_at: string | null; web_health: string | null; disk_pct: number | null; cert_days: number | null };
  /** What Google and Bing met (sql/crawl-watch.sql.tmpl, REQ-785); absent until the business has applied the template. */
  crawlers?: HealCrawlers;
  note: string;
}
export interface HealCrawlers {
  last_minute: string | null;
  day: Array<{ engine: 'google' | 'bing'; hits: number; e5xx: number; down: number; app: number; slow: number; avg_ms: number }>;
  days: Array<{ day: string; hits: number; e5xx: number; slow: number; avg_ms: number }>;
  failing: Array<{ path: string; status: number; count: number; last: string }>;
}

/** One line for the card: nothing seen, all well, or how many answers failed in the last 24 hours. */
export function crawlerVerdict(c: HealCrawlers): string {
  const hits = c.day.reduce((n, d) => n + d.hits, 0);
  if (hits === 0) return 'No crawler visit reached the server in the last 24 hours.';
  const bad = c.day.reduce((n, d) => n + d.e5xx, 0);
  const slow = c.day.reduce((n, d) => n + d.slow, 0);
  if (bad === 0 && slow === 0) return `${hits} crawler visits in the last 24 hours, no server error, none slow.`;
  return `${hits} crawler visits in the last 24 hours: ${bad} server error${bad === 1 ? '' : 's'}, ${slow} slow answer${slow === 1 ? '' : 's'} (5 seconds or more).`;
}

/** What needs a person first, then what is being fixed, then the last week's fixes. */
export function healSections(s: HealStatus): { needs: HealIncident[]; fixing: HealIncident[]; fixed: HealIncident[] } {
  return {
    needs: s.incidents.filter((i) => i.status === 'escalated'),
    fixing: s.incidents.filter((i) => i.status === 'open' || i.status === 'healing'),
    fixed: s.incidents.filter((i) => i.status === 'healed')
  };
}
