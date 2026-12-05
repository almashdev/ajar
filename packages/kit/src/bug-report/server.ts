import { MAX_SHOTS, MAX_SHOT_BYTES, MIN_HAPPENED, SEVERITIES, cleanContext, cleanLogs, imageKind, pagePath, redact, type LogEntry, type Severity } from './logs.ts';

// Report a bug, the server's side (reference platform release 37, 2340): the form a BugReportButton sends, checked and
// cleaned again (never trust the browser). The business route then stores the pictures (kit storage, private, under
// bug-reports/<id>/) and calls its database (sql/bug-report.sql.tmpl: app.bug_report_create).
export interface BugShot { bytes: Uint8Array; ext: string; mime: string; kind: 'auto' | 'upload' }
export interface BugReportInput {
  id: string; happened: string; expected: string | null; steps: string | null; severity: Severity; portal: string; page_path: string;
  context: Record<string, string | number | boolean>; client_logs: LogEntry[];
}
export type BugReportRead = { ok: true; report: BugReportInput; shots: BugShot[] } | { ok: false; status: number; message: string };

/** Reads the multipart form (report = JSON, shot = up to six images). `portals` are the portal names this business has. */
export async function readBugReport(form: FormData | null, o: { origin: string; portals: readonly string[]; schema?: string; build?: string | null; userAgent?: string | null }): Promise<BugReportRead> {
  let r: Record<string, unknown>;
  try { r = JSON.parse(String(form?.get('report') ?? '')) as Record<string, unknown>; } catch { return { ok: false, status: 400, message: 'The report is missing.' }; }
  const happened = typeof r.happened === 'string' ? r.happened.trim() : '';
  if (happened.length < MIN_HAPPENED) return { ok: false, status: 400, message: `Describe what happened in at least ${MIN_HAPPENED} characters.` };
  const sev = SEVERITIES.find(([k]) => k === r.severity)?.[0];
  if (!sev) return { ok: false, status: 400, message: 'Choose how bad it is.' };
  const files = (form?.getAll('shot') ?? []).filter((f): f is File => typeof f === 'object' && f !== null && 'arrayBuffer' in f && (f as File).size > 0);
  if (files.length > MAX_SHOTS) return { ok: false, status: 400, message: `At most ${MAX_SHOTS} pictures.` };
  if (files.some((f) => f.size > MAX_SHOT_BYTES)) return { ok: false, status: 413, message: 'Each picture must be under 5 MB.' };
  const shots: BugShot[] = [];
  for (const [i, f] of files.entries()) {
    const bytes = new Uint8Array(await f.arrayBuffer());
    const k = imageKind(bytes);
    if (!k) return { ok: false, status: 400, message: 'Pictures must be PNG, JPEG or WebP images.' };
    shots.push({ bytes, ext: k.ext, mime: k.mime, kind: i === 0 && r.auto_shot === true ? 'auto' : 'upload' });
  }
  const portal = o.portals.includes(String(r.portal)) ? String(r.portal) : (o.portals[0] ?? 'staff');
  const context = { ...cleanContext(r.context), ...(o.schema ? { schema: o.schema } : {}), build: o.build ?? o.schema ?? '', user_agent: redact(o.userAgent ?? '', 300), reported_at: new Date().toISOString() };
  return { ok: true, shots, report: {
    id: crypto.randomUUID(), happened: happened.slice(0, 4000), expected: typeof r.expected === 'string' && r.expected.trim() ? r.expected.slice(0, 2000) : null,
    steps: typeof r.steps === 'string' && r.steps.trim() ? r.steps.slice(0, 4000) : null, severity: sev, portal, page_path: pagePath(String(r.page ?? '/'), o.origin), context, client_logs: cleanLogs(r.logs, o.origin)
  } };
}

/** The storage key of a report's picture (built by the server, never from the browser). */
export const bugShotKey = (reportId: string, ext: string): string => `bug-reports/${reportId}/${crypto.randomUUID()}.${ext}`;
export const BUG_STATUSES = ['new', 'triaged', 'fixed', 'wont_fix'] as const;
export const BUG_STATUS_LABEL: Record<(typeof BUG_STATUSES)[number], string> = { new: 'New', triaged: 'Triaged', fixed: 'Fixed', wont_fix: "Won't fix" };
export const BUG_SEVERITY_LABEL: Record<Severity, string> = Object.fromEntries(SEVERITIES) as Record<Severity, string>;
