import type { Block } from '@almash/kit/native-app/view';
import { readyState, type ReadyLine } from '@almash/kit/ready/model';

/** Good to go or Not yet as phone blocks: the answer, and only what is missing. A line with a page of the app opens it; a place
 *  on the website's own page (#pay, #deposit) is offered by the view itself. */
export function readyBlocks(lines: readonly ReadyLine[], what: string): Block[] {
  const s = readyState(lines, what), open = [...s.missing, ...s.extra];
  return [{ t: 'note', tone: s.good ? 'ok' : 'warn', text: `${s.title}. ${s.line}` },
    ...(open.length ? [{ t: 'list', items: open.map((l) => ({ id: l.key, title: l.label, detail: [l.hint, l.who ? `Waiting for ${l.who}.` : l.optional ? 'Good to do too.' : ''].filter(Boolean).join(' '), ...(l.href?.startsWith('/') && !l.who ? { to: l.href } : {}) })) } as Block] : [])];
}
