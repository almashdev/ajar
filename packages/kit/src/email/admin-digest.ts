// The Admin's daily email (kit 0.2.0; reference platform release 50, 5051): the lines sql/admin-email-quiet.sql.tmpl
// held back, as a count by kind and one line per kind with "and N more like it". The business wraps the body in its own
// email layout (its brand) and queues it as template admin_digest, category staff, which the gate always lets through.

export interface DigestLine { id: number; template: string; subject: string; times?: number; day: string }

export function adminDigest(lines: readonly DigestLine[], adminUrl: string): { subject: string; text: string; items: Array<{ line: string; more: number }>; ids: number[] } {
  const byKind = new Map<string, DigestLine[]>();
  for (const l of lines) byKind.set(l.template, [...(byKind.get(l.template) ?? []), l]);
  const count = (g: readonly DigestLine[]) => g.reduce((t, l) => t + (l.times ?? 1), 0);
  const items = [...byKind.values()].sort((a, b) => count(b) - count(a)).map((g) => ({ line: (g[g.length - 1] as DigestLine).subject, more: count(g) - 1 }));
  const n = count(lines);
  const subject = `Your daily summary: ${n} ${n === 1 ? 'update' : 'updates'}`;
  const text = [`${n} ${n === 1 ? 'update' : 'updates'} since the last summary. Nothing here needed you at once.`, '',
    ...items.map((i) => `- ${i.line}${i.more ? ` (and ${i.more} more like it)` : ''}`), '', `Open the Admin portal: ${adminUrl}`,
    'Choose which emails come at once on your Notifications page.'].join('\n');
  return { subject, text, items, ids: lines.map((l) => l.id) };
}
