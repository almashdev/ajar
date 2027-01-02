import type { Block } from '@almash/kit/native-app/view';
import { lineWords, netWords, type Statement } from '@/features/money/words';
import { day, money } from '@/lib/format';

/** A lister statement in the app, for the lister and for Finance: the same lines as StatementView on the website. */
export function statementBlocks(s: Statement): Block[] {
  const m = (c: number) => money(c, s.currency);
  return [
    { t: 'stats', items: [{ label: 'carried forward from before', value: m(s.carried_cents) }, { label: netWords(s.net_cents).toLowerCase(), value: m(Math.abs(s.net_cents)) }] },
    { t: 'list', title: 'This month', empty: 'Nothing in this month.', items: s.lines.map((l) => ({ id: l.id, title: l.title, detail: [day(l.on_day), lineWords(l, m)].filter(Boolean).join(', '), trailing: m(l.cents) })) },
    ...(s.waiting.length ? [{ t: 'list', title: 'Not collected yet, and not in the amount above', items: s.waiting.map((w) => ({ id: w.ref, title: `${w.title} (${w.ref})`, detail: w.why, trailing: m(w.cents) })) } as Block] : []),
    ...(s.note ? [{ t: 'p', text: s.note } as Block] : [])
  ];
}
